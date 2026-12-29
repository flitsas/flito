process.env.TZ = 'UTC';
// Épica #15147 (PR 3/3, bloque backend) — la cola de Comprobantes expone el origen de carga y, solo con origen 'correo',
// remitente y asunto (cuasi-PII → `logPiiAccess`). Router real + `testToken` + motor de permisos; `db` es el mock keyed
// (ignora el where), así que el filtro se afirma sobre SQL RENDERIZADO (condicion exportada Y el where que usó la consulta).
//
// Mutantes que estos tests deben matar (informativos; el impl no muta):
//   · NULL → 'manual' (quitar el default) → «manual NULL» cae.
//   · exponer remitente/asunto con origen manual → «solo con origen correo» cae.
//   · quitar `logPiiAccess` → «lectura con correo registra» cae; registrarlo siempre → «sin correo no registra» cae.
//   · 'manual' sin `IS NULL` → «filtro manual incluye NULL» cae.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { getTableName } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { crearEspia } from '../helpers/espia-drizzle.js';
import { testToken, type TestRole } from '../helpers/auth.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }) }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/historial/permisos-intentos-denegados.js', () => ({
  registrarIntentoDenegado: vi.fn().mockResolvedValue(undefined), ventanaActual: () => new Date(), VENTANA_DEDUP_MS: 3_600_000,
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn(), presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn() }));
const piiMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/pii-audit.js', () => ({ logPiiAccess: piiMock, logPiiAccessOrThrow: piiMock }));

const { flitoComprobantes } = await import('../../src/db/schema.js');
const { condicionesListado } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.service.js');

const T_COMP = getTableName(flitoComprobantes);
const BASE = '/api/flito/comprobantes';
const ID = '71030cce-1a4c-4fb6-855d-fcc80aadc4e9';
const LOTE = '9c1d4d5e-3b7a-4c2e-9f0a-1b2c3d4e5f60';
const REMITENTE = 'ops@proveedor.example';
const ASUNTO = 'Comprobante de pago SOAT';

const filaLista = (over: Record<string, unknown> = {}) => ({
  id: ID, loteId: LOTE, estado: 'pendiente', motivoPendiente: 'leido', detallePendiente: null, tipoDocumento: 'factura_soat', esPago: true,
  concepto: 'soat', tramiteId: null, tramiteIdFlit: null, tramitePlaca: null, cruce: null, placaLeida: 'ABC123', vinLeido: null, idFlitLeido: 'FLIT-1',
  valor: '350000.00', fechaDocumento: '2026-09-10', numeroDocumento: 'POL-1', emisor: 'Sura', marcadoPorDiferencia: false, diferenciaTarifa: null,
  diferenciaAceptadaEn: null, paginas: null, archivoNombre: 'lote.pdf', archivoContentType: 'application/pdf',
  createdAt: new Date('2026-09-15T12:00:00Z'), aplicadoEn: null, aplicadoAutomaticamente: false, descartadoEn: null,
  subidoPorNombre: 'fin@flitsas.io', aplicadoPorNombre: null, descartadoPorNombre: null,
  origenCarga: null, correoRemitente: null, correoAsunto: null,
  ...over,
});
const filaCorreo = (over: Record<string, unknown> = {}) => filaLista({ origenCarga: 'correo', correoRemitente: REMITENTE, correoAsunto: ASUNTO, ...over });

const espia = crearEspia(kdb);
async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.routes.js');
  app.use(BASE, router);
  app.use((err: { message?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: 'fallback', detalle: err.message });
  });
  return app;
}
const auth = async (role: TestRole) => `Bearer ${await testToken({ sub: 7, username: 'u@flitsas.io', role })}`;
const buscar = async (body: unknown) => request(await buildApp()).post(`${BASE}/buscar`).set('Authorization', await auth('financiera')).send(body as object);

beforeEach(() => { kdb.reset(); espia.reiniciar(); piiMock.mockClear(); });

describe('Épica #15147 — origen de carga en la cola (POST /buscar y GET /)', () => {
  it('origen NULL en BD → «manual», sin remitente ni asunto; sin correo NO se registra acceso PII', async () => {
    kdb.when.selectOnce(T_COMP, [{ total: 1 }]).selectOnce(T_COMP, [filaLista()]);
    const res = await buscar({});
    expect(res.status).toBe(200);
    expect(res.body.items[0]).toMatchObject({ origenCarga: 'manual', correoRemitente: null, correoAsunto: null });
    expect(piiMock).not.toHaveBeenCalled();
  });

  it('origen correo → trae remitente y asunto, y registra la lectura PII (campos y conteo, nunca los valores)', async () => {
    kdb.when.selectOnce(T_COMP, [{ total: 2 }]).selectOnce(T_COMP, [filaCorreo(), filaLista({ id: LOTE })]);
    const res = await buscar({});
    expect(res.status).toBe(200);
    expect(res.body.items[0]).toMatchObject({ origenCarga: 'correo', correoRemitente: REMITENTE, correoAsunto: ASUNTO });
    expect(res.body.items[1]).toMatchObject({ origenCarga: 'manual', correoRemitente: null, correoAsunto: null });
    expect(piiMock).toHaveBeenCalledTimes(1);
    const opts = piiMock.mock.calls[0]![1] as { resourceTipo: string; accion: string; camposAccedidos: string[]; motivo: string };
    expect(opts).toMatchObject({ resourceTipo: 'flito_comprobantes', accion: 'read', camposAccedidos: ['correo_remitente', 'correo_asunto'] });
    expect(JSON.stringify(opts)).not.toContain(REMITENTE);
    expect(JSON.stringify(opts)).not.toContain(ASUNTO);
  });

  it('remitente/asunto solo con origen correo: una fila manual con datos de correo (inconsistente) no los filtra al DTO', async () => {
    kdb.when.selectOnce(T_COMP, [{ total: 1 }]).selectOnce(T_COMP, [filaLista({ origenCarga: 'manual', correoRemitente: REMITENTE, correoAsunto: ASUNTO })]);
    const res = await buscar({});
    expect(res.body.items[0]).toMatchObject({ origenCarga: 'manual', correoRemitente: null, correoAsunto: null });
    expect(JSON.stringify(res.body)).not.toContain(REMITENTE);
    expect(piiMock).not.toHaveBeenCalled();
  });

  it('GET / también proyecta el origen y registra la lectura PII; el origen va por query sin PII', async () => {
    kdb.when.selectOnce(T_COMP, [{ total: 1 }]).selectOnce(T_COMP, [filaCorreo()]);
    const res = await request(await buildApp()).get(`${BASE}?origenCarga=correo`).set('Authorization', await auth('financiera'));
    expect(res.status).toBe(200);
    expect(res.body.items[0]).toMatchObject({ origenCarga: 'correo', correoRemitente: REMITENTE, correoAsunto: ASUNTO });
    expect(piiMock).toHaveBeenCalledTimes(1);
  });

  it('GET /:id (detalle) hereda los tres campos y registra la lectura PII', async () => {
    kdb.when.selectOnce(T_COMP, [filaCorreo()]).selectOnce(T_COMP, [{ extraccion: {}, extraccionDestino: null }]);
    const res = await request(await buildApp()).get(`${BASE}/${ID}`).set('Authorization', await auth('financiera'));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ origenCarga: 'correo', correoRemitente: REMITENTE, correoAsunto: ASUNTO });
    expect(piiMock).toHaveBeenCalledTimes(1);
    expect((piiMock.mock.calls[0]![1] as { motivo: string }).motivo).toContain('detalle');
  });

  it('origenCarga fuera del enum → 400 sin consultar (POST /buscar y GET /)', async () => {
    const res = await buscar({ origenCarga: 'whatsapp' });
    expect(res.status).toBe(400);
    expect(res.body.codigo).toBeDefined();
    const res2 = await request(await buildApp()).get(`${BASE}?origenCarga=otro`).set('Authorization', await auth('financiera'));
    expect(res2.status).toBe(400);
    expect(piiMock).not.toHaveBeenCalled();
  });

  it('sin la función de la cola → 403 (el filtro no abre nada nuevo)', async () => {
    const res = await request(await buildApp()).post(`${BASE}/buscar`).set('Authorization', await auth('auditor')).send({ origenCarga: 'correo' });
    expect(res.status).toBe(403);
    expect(piiMock).not.toHaveBeenCalled();
  });
});

describe('Épica #15147 — filtro por origen (SQL renderizado, parametrizado)', () => {
  const sqlDe = (q: ReturnType<typeof condicionesListado>) => new PgDialect().sqlToQuery(q!);

  it("'correo' → origen_carga = $1 (solo las de la ingesta), el literal va como parámetro", () => {
    const { sql, params } = sqlDe(condicionesListado({ origenCarga: 'correo', page: 1, pageSize: 50 }));
    expect(sql).toMatch(/"flito_comprobantes"\."origen_carga" = \$1/);
    expect(sql).not.toMatch(/is null/i);
    expect(params).toEqual(['correo']);
  });

  it("'manual' → incluye las filas con origen NULL (históricas) o 'manual'", () => {
    const { sql, params } = sqlDe(condicionesListado({ origenCarga: 'manual', page: 1, pageSize: 50 }));
    expect(sql).toMatch(/"flito_comprobantes"\."origen_carga" is null or "flito_comprobantes"\."origen_carga" = \$1/i);
    expect(params).toEqual(['manual']);
  });

  it('sin filtro de origen no se añade ninguna condición sobre origen_carga; combinado con otros filtros los suma', () => {
    expect(condicionesListado({ page: 1, pageSize: 50 })).toBeUndefined();
    const { sql, params } = sqlDe(condicionesListado({ estado: 'pendiente', origenCarga: 'correo', page: 1, pageSize: 50 }));
    expect(sql).toContain('origen_carga');
    expect(params).toEqual(['pendiente', 'correo']);
  });

  it('el POST /buscar aplica el filtro: el where de la consulta de la lista lleva origen_carga', async () => {
    kdb.when.selectOnce(T_COMP, [{ total: 0 }]).selectOnce(T_COMP, []);
    const res = await buscar({ origenCarga: 'manual' });
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
    const consultas = espia.condicionesLeidas().map((c) => new PgDialect().sqlToQuery(c as never).sql);
    expect(consultas.length).toBeGreaterThanOrEqual(2); // COUNT y página
    expect(consultas.every((q) => /origen_carga" is null/i.test(q))).toBe(true);
  });
});
