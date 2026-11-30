// Épica #14548 (ADR-0051, bloque B) — `POST /api/ia-consumo/registros/:id/contenido`, de punta a punta con supertest
// (B-01 … B-08 y B-19). La base es el mock keyed por tabla con el espía de lecturas (`helpers/espia-drizzle`): cada SELECT
// deja su tabla, sus columnas (serializadas con `PgDialect`) y su WHERE, y el orden auditoría → lectura del texto se
// afirma sobre lo que el servicio PIDIÓ, no sobre lo que el mock devolvió. `pii-audit.js` se mockea con sus dos vías y su
// error, como en `pii-audit.estricto.test.ts`.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import express, { type NextFunction, type Request, type Response } from 'express';
import { PgDialect } from 'drizzle-orm/pg-core';
import { getTableName, sql, type SQL } from 'drizzle-orm';
import { IA_MOTIVO_MAX, IA_MOTIVO_MIN, PROCESOS_CONTENIDO_RESTRINGIDO } from '@operaciones/shared-types';
import { createKeyedDb } from '../../helpers/keyed-db.js';
import { crearEspia } from '../../helpers/espia-drizzle.js';

const kdb = createKeyedDb();
const espia = crearEspia(kdb);

const m = vi.hoisted(() => {
  class PiiAccessLogError extends Error {}
  return {
    PiiAccessLogError,
    concedidas: new Set<string>(),
    logPiiAccess: vi.fn(),
    logPiiAccessOrThrow: vi.fn(),
    log: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  };
});

vi.mock('../../../src/db/client.js', () => ({ db: kdb.db }));
vi.mock('../../../src/shared/logger.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loggerFor: () => m.log,
}));
vi.mock('../../../src/shared/pii-audit.js', () => ({
  PiiAccessLogError: m.PiiAccessLogError,
  logPiiAccess: (...args: unknown[]) => m.logPiiAccess(...args),
  logPiiAccessOrThrow: (...args: unknown[]) => m.logPiiAccessOrThrow(...args),
}));
vi.mock('../../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../../src/shared/middleware/auth.js', () => ({
  authMiddleware: (req: Request, res: Response, next: NextFunction) => {
    if (!req.headers.authorization) {
      res.status(401).json({ error: 'No autenticado' });
      return;
    }
    // `X-Prueba-Usuario` cambia el usuario del limitador: cada caso usa el suyo y solo B-08 agota el cupo.
    (req as Request & { user?: unknown }).user = { sub: Number(req.headers['x-prueba-usuario'] ?? 7), username: 'ops@flit.io', role: 'admin' };
    next();
  },
}));
vi.mock('../../../src/shared/middleware/exigir-funcion.js', () => ({
  exigirFuncion: (codigo: string) => (_req: Request, res: Response, next: NextFunction) => {
    if (m.concedidas.has(codigo)) {
      next();
      return;
    }
    res.status(403).json({ error: 'No tienes permiso para esta acción.', funcion: codigo });
  },
  tieneFuncion: async () => false,
  funcionesConcedidas: async (_req: Request, codigos: readonly string[]) => new Set(codigos.filter((c) => m.concedidas.has(c))),
}));

// Después de los mocks: el servicio importa la base.
const { calcularVentana } = await import('../../../src/modules/ia-consumo/ia-consumo.service.js');
const { MENSAJES_IA, MENSAJE_MOTIVO_INVALIDO } = await import('../../../src/modules/ia-consumo/ia-consumo.errors.js');
const { PROCESOS_IA_FLITO } = await import('../../../src/shared/ia-consumo/catalogo.js');
const { hoyColombia } = await import('../../../src/shared/utils/fecha-rango.js');
const { errorHandler } = await import('../../../src/shared/middleware/errorHandler.js');

const dialecto = new PgDialect();
const BASE = '/api/ia-consumo';
const AUTH = 'Bearer prueba';
const UUID = '0190c0de-0000-7000-8000-000000000001';
const TABLA_LOG = 'ia_consumo_log';
const TABLA_DETALLE = 'ia_consumo_detalle';
/** 12 caracteres (B-02). */
const MOTIVO = 'Revisión OCR';
const PROMPT = 'PROMPT-MARCADOR-7f3a: lee la factura del vehículo';
const RESPUESTA = 'RESPUESTA-MARCADOR-9c2e: {"placa":"ABC123"}';
const ventana = calcularVentana(hoyColombia(), 3);

/** Cada SELECT que el servicio pidió: su tabla y sus columnas ya en SQL. */
const lecturas: { tabla: string; columnas: string }[] = [];

function capturarLecturas(): void {
  const base = kdb.select.getMockImplementation() as (...a: unknown[]) => Record<string, unknown>;
  kdb.select.mockImplementation((...args: unknown[]) => {
    const chain = base(...args);
    const columnas = Object.values((args[0] ?? {}) as Record<string, unknown>)
      .map((columna) => dialecto.sqlToQuery(sql`${columna}`).sql).join(', ');
    const lectura = { tabla: '__sin_from__', columnas };
    lecturas.push(lectura);
    const from = chain.from as (t: unknown) => unknown;
    chain.from = (tabla: unknown) => {
      lectura.tabla = getTableName(tabla as never);
      return from(tabla);
    };
    return chain;
  });
}

const TEXTO = /prompt_texto|respuesta_texto/;
const lecturasDeTexto = () => lecturas.filter((l) => TEXTO.test(l.columnas));
/** Los WHERE de los SELECT, en orden y en SQL (espía compartido). */
const wheres = () => espia.condicionesLeidas().map((c) => dialecto.sqlToQuery(c as SQL));

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../../src/modules/ia-consumo/ia-consumo.routes.js');
  app.use(BASE, router);
  app.use(errorHandler);
  return app;
}

let usuario = 1000;
const pedir = (app: express.Express, cuerpo: unknown, id = UUID, query = '', quien = usuario) =>
  request(app).post(`${BASE}/registros/${id}/contenido${query}`).set('Authorization', AUTH)
    .set('X-Prueba-Usuario', String(quien)).send(cuerpo as object);

/** Un registro de la ventana con detalle guardado, y su texto. */
function conContenido(proceso = 'ocr_factura_soat'): void {
  kdb.when.selectOnce(TABLA_LOG, [{ proceso, tieneContenido: true }]);
  kdb.when.selectOnce(TABLA_DETALLE, [{ promptTexto: PROMPT, respuestaTexto: RESPUESTA }]);
}

/** Lo que había leído el servicio cuando se escribió la auditoría. */
let alAuditar: { lecturas: number; deTexto: number } | null = null;

beforeEach(() => {
  kdb.reset();
  espia.reiniciar();
  capturarLecturas();
  lecturas.length = 0;
  alAuditar = null;
  usuario += 1;
  m.concedidas.clear();
  m.concedidas.add('ia_consumo.registros.ver');
  m.concedidas.add('ia_consumo.contenido.ver');
  m.logPiiAccess.mockReset().mockResolvedValue(undefined);
  m.logPiiAccessOrThrow.mockReset().mockImplementation(async () => {
    alAuditar = { lecturas: lecturas.length, deTexto: lecturasDeTexto().length };
  });
  for (const f of Object.values(m.log)) f.mockClear();
});

describe('permiso (B-01)', () => {
  it('con `ia_consumo.registros.ver` y sin `ia_consumo.contenido.ver`: 403 con esa función, sin auditoría y sin leer', async () => {
    m.concedidas.delete('ia_consumo.contenido.ver');
    conContenido();
    const r = await pedir(await buildApp(), { motivo: MOTIVO });
    expect(r.status).toBe(403);
    expect(r.body.funcion).toBe('ia_consumo.contenido.ver');
    expect(lecturas).toHaveLength(0);
    expect(m.logPiiAccessOrThrow).not.toHaveBeenCalled();
    expect(m.logPiiAccess).not.toHaveBeenCalled();
  });
});

describe('contenido con motivo (B-02)', () => {
  it('admin con un motivo de 12 caracteres: 200 con prompt y respuesta, y la auditoría escrita ANTES de leer el texto', async () => {
    conContenido();
    const r = await pedir(await buildApp(), { motivo: MOTIVO });
    expect(MOTIVO).toHaveLength(12);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ promptTexto: PROMPT, respuestaTexto: RESPUESTA });
    expect(r.headers['cache-control']).toBe('no-store');

    expect(m.logPiiAccessOrThrow).toHaveBeenCalledTimes(1);
    expect(m.logPiiAccessOrThrow.mock.calls[0]![1]).toEqual({
      resourceTipo: 'ia_consumo_contenido',
      resourceId: null,
      accion: 'read',
      camposAccedidos: ['prompt_texto', 'respuesta_texto'],
      motivo: `id:${UUID} · ${MOTIVO}`,
    });
    // La vía abierta no se usa aquí: el contenido no sale sin su auditoría.
    expect(m.logPiiAccess).not.toHaveBeenCalled();

    // El orden, sobre lo que el servicio pidió: una lectura sin texto, la auditoría, y después la del texto.
    expect(alAuditar).toEqual({ lecturas: 1, deTexto: 0 });
    expect(lecturas.map((l) => l.tabla)).toEqual([TABLA_LOG, TABLA_DETALLE]);
    expect(lecturas[0]!.columnas).not.toMatch(TEXTO);
    expect(lecturas[1]!.columnas).toBe('"ia_consumo_detalle"."prompt_texto", "ia_consumo_detalle"."respuesta_texto"');
    const [delRegistro, delDetalle] = wheres();
    expect(delRegistro!.sql).toContain('"ia_consumo_log"."id" = $1');
    expect(delRegistro!.params[0]).toBe(UUID);
    expect(delDetalle!.sql).toBe('"ia_consumo_detalle"."consumo_id" = $1');
    expect(delDetalle!.params).toEqual([UUID]);
  });

  it('el motivo de la auditoría cabe en los 200 caracteres de la columna con el motivo más largo (150)', async () => {
    conContenido();
    const largo = 'm'.repeat(IA_MOTIVO_MAX);
    expect((await pedir(await buildApp(), { motivo: largo })).status).toBe(200);
    const motivo = (m.logPiiAccessOrThrow.mock.calls[0]![1] as { motivo: string }).motivo;
    expect(motivo).toBe(`id:${UUID} · ${largo}`);
    expect(motivo.length).toBeLessThanOrEqual(200);
  });
});

describe('regla del motivo (B-03)', () => {
  it.each([
    ['9 caracteres', 'x'.repeat(IA_MOTIVO_MIN - 1)],
    ['151 caracteres', 'x'.repeat(IA_MOTIVO_MAX + 1)],
    ['seis dígitos seguidos', 'cédula 123456 revisar'],
    ['más de seis dígitos seguidos', 'teléfono 3001234567'],
    ['un correo', 'pedido de ana@ejemplo.co'],
    ['un carácter de control', 'revisar\u0000factura'],
    ['un salto de línea', 'revisar\nfactura OCR'],
    ['un control C1', 'revisar\u0085factura'],
    ['vacío', ''],
  ])('%s: 400 `datos_invalidos` con la regla, sin repetir el motivo, sin leer ni auditar', async (_caso, motivo) => {
    conContenido();
    const r = await pedir(await buildApp(), { motivo });
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ error: MENSAJE_MOTIVO_INVALIDO, codigo: 'datos_invalidos' });
    expect(lecturas).toHaveLength(0);
    expect(m.logPiiAccessOrThrow).not.toHaveBeenCalled();
  });

  it('el mensaje dice la regla del diseño (§8.5)', () => {
    expect(MENSAJE_MOTIVO_INVALIDO).toBe(
      'El motivo debe tener entre 10 y 150 caracteres y no puede incluir números de 6 o más cifras ni correos.',
    );
    expect([IA_MOTIVO_MIN, IA_MOTIVO_MAX]).toEqual([10, 150]);
  });

  it.each([
    ['10 caracteres', 'x'.repeat(IA_MOTIVO_MIN)],
    ['150 caracteres', 'x'.repeat(IA_MOTIVO_MAX)],
    ['cinco dígitos seguidos', 'caso 12345 de soporte'],
    ['una arroba que no es correo', 'revisar con @soporte hoy'],
  ])('%s: 200', async (_caso, motivo) => {
    conContenido();
    expect((await pedir(await buildApp(), { motivo })).status).toBe(200);
  });

  it('sin motivo es la regla; una clave de más o un cuerpo que no es objeto, el 400 genérico', async () => {
    const app = await buildApp();
    expect((await pedir(app, {})).body).toEqual({ error: MENSAJE_MOTIVO_INVALIDO, codigo: 'datos_invalidos' });
    expect((await pedir(app, { motivo: MOTIVO, extra: 1 })).body).toEqual({ error: MENSAJES_IA.datos_invalidos, codigo: 'datos_invalidos' });
    expect((await pedir(app, [MOTIVO])).body).toEqual({ error: MENSAJES_IA.datos_invalidos, codigo: 'datos_invalidos' });
    expect(lecturas).toHaveLength(0);
  });

  it('un motivo enorme se rechaza sin retroceso cuadrático en la regla del correo', async () => {
    const enorme = 'a'.repeat(50_000);
    const inicio = Date.now();
    const r = await pedir(await buildApp(), { motivo: enorme });
    expect(r.status).toBe(400);
    expect(Date.now() - inicio).toBeLessThan(2_000);
  });
});

describe('vía cerrada (B-04)', () => {
  it('si la auditoría no se escribe: 503 `auditoria_no_disponible`, sin texto en el cuerpo y sin leer `prompt_texto`', async () => {
    conContenido();
    m.logPiiAccessOrThrow.mockRejectedValue(new m.PiiAccessLogError('no se pudo registrar el acceso a datos personales'));
    const r = await pedir(await buildApp(), { motivo: MOTIVO });
    expect(r.status).toBe(503);
    expect(r.body).toEqual({ error: MENSAJES_IA.auditoria_no_disponible, codigo: 'auditoria_no_disponible' });
    expect(JSON.stringify(r.body)).not.toContain('MARCADOR');
    expect(lecturas.map((l) => l.tabla)).toEqual([TABLA_LOG]);
    expect(lecturasDeTexto()).toHaveLength(0);
  });
});

describe('procesos restringidos (B-05)', () => {
  it.each(PROCESOS_CONTENIDO_RESTRINGIDO.map((p) => [p]))('%s: 403 `contenido_restringido`, sin auditoría y sin SELECT de texto', async (proceso) => {
    conContenido(proceso);
    const r = await pedir(await buildApp(), { motivo: MOTIVO });
    expect(r.status).toBe(403);
    expect(r.body).toEqual({ error: MENSAJES_IA.contenido_restringido, codigo: 'contenido_restringido' });
    expect(m.logPiiAccessOrThrow).not.toHaveBeenCalled();
    expect(m.logPiiAccess).not.toHaveBeenCalled();
    expect(lecturas.map((l) => l.tabla)).toEqual([TABLA_LOG]);
    expect(lecturasDeTexto()).toHaveLength(0);
  });
});

describe('sin detalle guardado (B-06)', () => {
  it('404 `sin_contenido` sin auditoría y sin leer el texto', async () => {
    kdb.when.selectOnce(TABLA_LOG, [{ proceso: 'ocr_factura_soat', tieneContenido: false }]);
    const r = await pedir(await buildApp(), { motivo: MOTIVO });
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: MENSAJES_IA.sin_contenido, codigo: 'sin_contenido' });
    expect(m.logPiiAccessOrThrow).not.toHaveBeenCalled();
    expect(lecturasDeTexto()).toHaveLength(0);
    // Si existe el detalle lo dice un EXISTS, no una lectura del texto.
    expect(lecturas[0]!.columnas).toContain('EXISTS (SELECT 1 FROM "ia_consumo_detalle"');
  });
});

describe('fuera de la ventana o inexistente (B-07)', () => {
  it('404 `no_encontrado`, el mismo cuerpo en los dos casos, sin auditoría; la consulta va acotada a la ventana', async () => {
    const app = await buildApp();
    // La base no devuelve la fila: o no existe, o el WHERE de la ventana la deja fuera.
    const r = await pedir(app, { motivo: MOTIVO });
    const otro = await pedir(app, { motivo: MOTIVO }, '0190c0de-0000-7000-8000-0000000000ff');
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: MENSAJES_IA.no_encontrado, codigo: 'no_encontrado' });
    expect(otro.body).toEqual(r.body);
    expect(m.logPiiAccessOrThrow).not.toHaveBeenCalled();
    expect(lecturasDeTexto()).toHaveLength(0);

    const [where] = wheres();
    expect(where!.sql).toContain('"ia_consumo_log"."fecha_inicio" >=');
    expect(where!.sql).toContain('"ia_consumo_log"."fecha_inicio" <');
    expect(where!.params).toEqual(expect.arrayContaining([UUID, ventana.desde, ventana.hasta]));
  });

  it('un id que no es uuid es 400 genérico, y una query string también; ninguno lee', async () => {
    const app = await buildApp();
    expect((await pedir(app, { motivo: MOTIVO }, 'no-es-uuid')).body).toEqual({ error: MENSAJES_IA.datos_invalidos, codigo: 'datos_invalidos' });
    expect((await pedir(app, { motivo: MOTIVO }, UUID, '?motivo=x')).status).toBe(400);
    expect(lecturas).toHaveLength(0);
  });
});

describe('límite de contenido (B-08)', () => {
  it('20 lecturas por minuto pasan y la 21.ª responde 429 con no-store', async () => {
    kdb.when.select(TABLA_LOG, [{ proceso: 'ocr_factura_soat', tieneContenido: true }]);
    kdb.when.select(TABLA_DETALLE, [{ promptTexto: PROMPT, respuestaTexto: RESPUESTA }]);
    const app = await buildApp();
    const quien = 9_001;
    for (let i = 1; i <= 20; i++) expect((await pedir(app, { motivo: MOTIVO }, UUID, '', quien)).status, `lectura ${i}`).toBe(200);
    const bloqueada = await pedir(app, { motivo: MOTIVO }, UUID, '', quien);
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.body.error).toBe('Demasiadas consultas seguidas. Espera un minuto.');
    expect(bloqueada.headers['cache-control']).toBe('no-store');
  });
});

describe('logs (§10)', () => {
  it('ni el motivo ni el texto llegan al logger, en ninguno de los caminos', async () => {
    const app = await buildApp();
    conContenido();
    await pedir(app, { motivo: MOTIVO });
    conContenido();
    m.logPiiAccessOrThrow.mockRejectedValueOnce(new m.PiiAccessLogError('no se pudo registrar el acceso a datos personales'));
    await pedir(app, { motivo: MOTIVO });
    conContenido('validar_identidad');
    await pedir(app, { motivo: MOTIVO });
    await pedir(app, { motivo: 'correo ana@ejemplo.co' });

    const llamadas = Object.values(m.log).flatMap((f) => f.mock.calls);
    // El 503 deja su línea, con el código: el aserto no pasa en vacío.
    expect(llamadas.length).toBeGreaterThan(0);
    const texto = JSON.stringify(llamadas);
    expect(texto).toContain('auditoria_no_disponible');
    for (const prohibido of [MOTIVO, 'ana@ejemplo.co', 'MARCADOR', 'ABC123']) expect(texto).not.toContain(prohibido);
  });
});

describe('denylist en shared-types (B-19)', () => {
  it('son `validar_identidad` y `recortar_cedula`, y ambos son claves del catálogo de procesos', () => {
    expect([...PROCESOS_CONTENIDO_RESTRINGIDO]).toEqual(['validar_identidad', 'recortar_cedula']);
    for (const proceso of PROCESOS_CONTENIDO_RESTRINGIDO) expect(Object.keys(PROCESOS_IA_FLITO)).toContain(proceso);
  });
});
