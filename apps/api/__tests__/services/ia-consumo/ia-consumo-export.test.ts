// Épica #14548 (ADR-0051, bloque B) — `POST /api/ia-consumo/registros/exportar`, de punta a punta con supertest
// (B-09 … B-13, B-15 … B-17, B-21 y B-22). Plantilla: `flito-comparendos-export.test.ts`.
//   · El tope se baja por entorno a 3 en vez de montar 2 000 filas: lo que se prueba es el BORDE (tope, tope + 1).
//   · Cada SELECT deja su tabla, sus columnas en SQL (`PgDialect`), su `limit` y su WHERE: se afirma sobre lo que el
//     servicio pidió, no sobre lo que el mock devolvió.
//   · `csvDesdeFilas` se envuelve, no se sustituye: el CSV que se afirma es el de verdad, y el envoltorio deja constancia
//     de CUÁNDO se armó, para fijar que la auditoría `export` va antes del primer byte.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import express, { type NextFunction, type Request, type Response } from 'express';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PgDialect } from 'drizzle-orm/pg-core';
import { getTableColumns, getTableName, sql } from 'drizzle-orm';
import { TOPE_EXPORT_POR_DEFECTO } from '@operaciones/shared-types';
import { createKeyedDb } from '../../helpers/keyed-db.js';

const m = vi.hoisted(() => {
  class PiiAccessLogError extends Error {}
  return {
    PiiAccessLogError,
    tope: 3 as number | null,
    orden: [] as string[],
    concedidas: new Set<string>(),
    logPiiAccess: vi.fn(),
    logPiiAccessOrThrow: vi.fn(),
    log: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  };
});

vi.mock('../../../src/config/env.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/config/env.js')>();
  return {
    ...actual,
    env: new Proxy(actual.env as Record<string, unknown>, {
      get(objetivo, prop) {
        if (prop === 'IA_CONSUMO_EXPORT_MAX_FILAS' && m.tope !== null) return m.tope;
        return objetivo[prop as string];
      },
    }),
  };
});

const kdb = createKeyedDb();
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
vi.mock('../../../src/shared/utils/csv.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/shared/utils/csv.js')>();
  return {
    ...actual,
    csvDesdeFilas: (...args: Parameters<typeof actual.csvDesdeFilas>) => {
      m.orden.push('csv');
      return actual.csvDesdeFilas(...args);
    },
  };
});
vi.mock('../../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../../src/shared/middleware/auth.js', () => ({
  authMiddleware: (req: Request, res: Response, next: NextFunction) => {
    if (!req.headers.authorization) {
      res.status(401).json({ error: 'No autenticado' });
      return;
    }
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

// Después de los mocks: el servicio lee `env` y la base.
const { iaConsumoLog } = await import('../../../src/db/schema.js');
const { calcularVentana } = await import('../../../src/modules/ia-consumo/ia-consumo.service.js');
const {
  CABECERA_EXPORT, MARCA_RECORTE, instanteColombiaCsv, metadatosCsv, nombreArchivoExportIa,
} = await import('../../../src/modules/ia-consumo/ia-consumo.export.service.js');
const { MENSAJES_IA, mensajeFueraDeVentana } = await import('../../../src/modules/ia-consumo/ia-consumo.errors.js');
const { hoyColombia } = await import('../../../src/shared/utils/fecha-rango.js');

const dialecto = new PgDialect();
const BASE = '/api/ia-consumo';
const AUTH = 'Bearer prueba';
const TABLA = 'ia_consumo_log';
const TOPE = 3;
/** Texto de un detalle. Ninguna celda del CSV puede llevarlo (B-10). */
const MARCADOR = 'TEXTO-DE-DETALLE-4b1d';
const PLACA = 'ABC123';

const sumarDias = (fecha: string, dias: number): string =>
  new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
const hoy = hoyColombia();
const ventana = calcularVentana(hoy, 3);
const cuerpo = (over: Record<string, unknown> = {}) => ({ desde: sumarDias(hoy, -6), hasta: hoy, ...over });

/** Columnas de `ia_consumo_log` en orden de esquema, del esquema y no copiadas: así la lista blanca no se afirma contra sí misma. */
const COLUMNAS_DEL_ESQUEMA = Object.values(getTableColumns(iaConsumoLog)).map((c) => c.name);

/** Una fila de `ia_consumo_log` tal como la devuelve la base, con las 43 columnas. */
function fila(n: number, over: Record<string, unknown> = {}) {
  return {
    id: `0190c0de-0000-7000-8000-${n.toString(16).padStart(12, '0')}`, correlacionId: '0190c0de-0000-7000-8000-0000000000aa',
    intento: 1, pasada: 1,
    fechaInicio: new Date('2026-11-20T20:00:00Z'), fechaFin: new Date('2026-11-20T20:00:02.500Z'),
    latenciaMs: 2500, aplicativo: 'flit', servicio: 'ocr', ambiente: 'dev', tenantId: null,
    usuarioId: '7', usuarioLogin: 'ana@ejemplo.co', origen: 'usuario', modulo: 'soat', proceso: 'ocr_factura_soat',
    tipoTarea: 'ocr', placa: PLACA, entidadTipo: 'soat', entidadId: 'ent-1',
    archivoMime: 'application/pdf', archivoBytes: 12_345, archivoPaginas: 2, archivoSha256: 'ab12',
    proveedor: 'anthropic', modeloSolicitado: 'claude-haiku-4-5', modeloRespondido: 'claude-haiku-4-5-20251001',
    idRespuestaProveedor: 'msg_1', maxTokens: 1024, promptCodigo: 'factura', promptVersion: '1', promptHash: 'h1',
    httpStatus: 200, resultado: 'exito', stopReason: 'end_turn', errorCodigo: null, errorMensaje: null,
    tokensEntrada: 10, tokensSalida: 20, tokensCacheLectura: 0, tokensCacheEscritura: 0, costoUsdEstimado: '0.000100',
    metadatos: { cache: 'hit', n: 1 },
    ...over,
  };
}
const filas = (n: number) => Array.from({ length: n }, (_, i) => fila(i + 1));

/** Cada SELECT que el servicio pidió: tabla, columnas en SQL, `limit` y WHERE. */
const consultas: { tabla: string; columnas: string; limit: number | null; where: unknown }[] = [];

function capturarConsultas(): void {
  const base = kdb.select.getMockImplementation() as (...a: unknown[]) => Record<string, unknown>;
  kdb.select.mockImplementation((...args: unknown[]) => {
    const chain = base(...args);
    const columnas = Object.values((args[0] ?? {}) as Record<string, unknown>)
      .map((columna) => dialecto.sqlToQuery(sql`${columna}`).sql).join(', ');
    const consulta = { tabla: '__sin_from__', columnas, limit: null as number | null, where: null as unknown };
    consultas.push(consulta);
    const from = chain.from as (t: unknown) => unknown;
    chain.from = (tabla: unknown) => { consulta.tabla = getTableName(tabla as never); return from(tabla); };
    const limit = chain.limit as (n: number) => unknown;
    chain.limit = (n: number) => { consulta.limit = n; return limit(n); };
    const where = chain.where as (c: unknown) => unknown;
    chain.where = (c: unknown) => { consulta.where = c; return where(c); };
    return chain;
  });
}

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../../src/modules/ia-consumo/ia-consumo.routes.js');
  app.use(BASE, router);
  return app;
}

/** La respuesta en bytes, sin que supertest la decodifique (el BOM se afirma byte a byte). */
const binario = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const partes: Buffer[] = [];
  res.on('data', (parte: Buffer) => partes.push(parte));
  res.on('end', () => cb(null, Buffer.concat(partes)));
};

let usuario = 2000;
const exportar = (app: express.Express, datos: unknown = cuerpo(), query = '', quien = usuario) =>
  request(app).post(`${BASE}/registros/exportar${query}`).set('Authorization', AUTH).set('X-Prueba-Usuario', String(quien))
    .send(datos as object).buffer(true).parse(binario);
const json = (r: request.Response) => JSON.parse((r.body as Buffer).toString('utf8'));

/** CSV RFC 4180 con `;` y CRLF, sin el BOM: filas de celdas. */
function parsearCsv(texto: string): string[][] {
  const salida: string[][] = [];
  let filaActual: string[] = [];
  let celda = '';
  let entreComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!;
    if (entreComillas) {
      if (c === '"' && texto[i + 1] === '"') { celda += '"'; i++; } else if (c === '"') entreComillas = false; else celda += c;
    } else if (c === '"') entreComillas = true;
    else if (c === ';') { filaActual.push(celda); celda = ''; }
    else if (c === '\r' && texto[i + 1] === '\n') { filaActual.push(celda); salida.push(filaActual); filaActual = []; celda = ''; i++; }
    else celda += c;
  }
  return salida;
}
const tablaDe = (r: request.Response) => parsearCsv((r.body as Buffer).toString('utf8').replace(/^\uFEFF/, ''));
const celda = (tabla: string[][], filaN: number, columna: string) => tabla[filaN]![tabla[0]!.indexOf(columna)];

/** `esNombreDeExport('consumo-ia', nombre, 'csv')` de `apps/web/src/components/flito/ExportarCola.tsx`, con su misma forma. */
function esNombreDeExport(prefijo: string, nombre: string, extension: string): boolean {
  const partes = new RegExp(`^${prefijo}_(\\d{4})(\\d{2})(\\d{2})-(\\d{2})(\\d{2})\\.${extension}$`).exec(nombre);
  if (!partes) return false;
  const [anio, mes, dia, hora, minuto] = partes.slice(1).map(Number) as [number, number, number, number, number];
  return anio >= 2020 && anio <= 2100 && mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31 && hora <= 23 && minuto <= 59;
}

beforeEach(() => {
  kdb.reset();
  capturarConsultas();
  consultas.length = 0;
  m.tope = TOPE;
  m.orden.length = 0;
  usuario += 1;
  m.concedidas.clear();
  m.concedidas.add('ia_consumo.registros.ver');
  m.concedidas.add('ia_consumo.registros.exportar');
  m.logPiiAccess.mockReset().mockResolvedValue(undefined);
  m.logPiiAccessOrThrow.mockReset().mockImplementation(async () => { m.orden.push('auditoria'); });
  for (const f of Object.values(m.log)) f.mockClear();
});

describe('el fichero (B-09)', () => {
  it('filas ≤ tope: 200 text/csv con BOM, `;`, CRLF y la cabecera de las 43 columnas en orden de esquema', async () => {
    kdb.when.select(TABLA, filas(2));
    const r = await exportar(await buildApp());
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(r.headers['cache-control']).toBe('no-store');
    const disposicion = /^attachment; filename="([^"]+)"$/.exec(String(r.headers['content-disposition']));
    expect(disposicion).not.toBeNull();
    expect(disposicion![1]).toMatch(/^consumo-ia_\d{8}-\d{4}\.csv$/);
    expect(esNombreDeExport('consumo-ia', disposicion![1]!, 'csv')).toBe(true);

    const bytes = r.body as Buffer;
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const texto = bytes.toString('utf8').slice(1);
    const lineas = texto.split('\r\n');
    expect(lineas).toHaveLength(4); // cabecera, dos filas y la línea vacía tras el último CRLF
    expect(lineas.at(-1)).toBe('');
    expect(texto.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(COLUMNAS_DEL_ESQUEMA).toHaveLength(43);
    expect(lineas[0]).toBe(COLUMNAS_DEL_ESQUEMA.join(';'));
    expect([...CABECERA_EXPORT]).toEqual(COLUMNAS_DEL_ESQUEMA);
    const tabla = tablaDe(r);
    expect(tabla).toHaveLength(3);
    for (const filaCsv of tabla) expect(filaCsv).toHaveLength(43);
    expect(celda(tabla, 1, 'id')).toBe('0190c0de-0000-7000-8000-000000000001');
    expect(celda(tabla, 1, 'placa')).toBe(PLACA);
    expect(celda(tabla, 1, 'tenant_id')).toBe('');
  });

  it('el nombre lleva la fecha y la hora de Colombia, y nada del filtro', () => {
    expect(nombreArchivoExportIa(new Date('2026-11-21T04:30:00Z'))).toBe('consumo-ia_20261120-2330.csv');
    expect(nombreArchivoExportIa(new Date('2026-11-21T05:00:00Z'))).toBe('consumo-ia_20261121-0000.csv');
  });

  it('sin filas: la cabecera sola, con su auditoría `export` de 0 filas', async () => {
    const r = await exportar(await buildApp());
    expect(r.status).toBe(200);
    expect((r.body as Buffer).toString('utf8')).toBe(`\uFEFF${COLUMNAS_DEL_ESQUEMA.join(';')}\r\n`);
    expect((m.logPiiAccessOrThrow.mock.calls[0]![1] as { motivo: string }).motivo).toBe('filas=0 filtros_pii=ninguno');
  });
});

describe('sin contenido (B-10)', () => {
  it('el SQL no selecciona `prompt_texto` ni `respuesta_texto` ni toca `ia_consumo_detalle`, y el CSV no lleva su texto', async () => {
    // Aunque la base devolviera el texto del detalle junto a la fila, la lista blanca no lo copia al fichero.
    kdb.when.select(TABLA, [fila(1, { promptTexto: MARCADOR, respuestaTexto: MARCADOR })]);
    kdb.when.select('ia_consumo_detalle', [{ promptTexto: MARCADOR, respuestaTexto: MARCADOR }]);
    const r = await exportar(await buildApp());
    expect(r.status).toBe(200);
    expect(consultas.map((c) => c.tabla)).toEqual([TABLA]);
    expect(consultas[0]!.columnas).not.toMatch(/prompt_texto|respuesta_texto|ia_consumo_detalle/);
    // Las 43 columnas, una a una, y ninguna expresión de más.
    expect(consultas[0]!.columnas).toBe(COLUMNAS_DEL_ESQUEMA.map((c) => `"ia_consumo_log"."${c}"`).join(', '));
    expect((r.body as Buffer).toString('utf8')).not.toContain(MARCADOR);
  });
});

describe('el tope (B-11)', () => {
  it('exactamente el tope se entrega entero, en UNA lectura con `limit` tope + 1', async () => {
    kdb.when.select(TABLA, filas(TOPE));
    const r = await exportar(await buildApp());
    expect(r.status).toBe(200);
    expect(tablaDe(r)).toHaveLength(TOPE + 1);
    expect(consultas).toHaveLength(1);
    expect(consultas[0]!.limit).toBe(TOPE + 1);
    expect(consultas[0]!.columnas).not.toMatch(/count/i);
  });

  it('tope + 1 filas: 422 JSON con el tope, sin `Content-Disposition`, con rastro `search` y sin rastro `export`', async () => {
    kdb.when.select(TABLA, filas(TOPE + 1));
    const r = await exportar(await buildApp(), cuerpo({ filtros: { placa: PLACA, modulo: 'soat' } }));
    expect(r.status).toBe(422);
    expect(r.headers['content-type']).toContain('application/json');
    expect(r.headers['content-disposition']).toBeUndefined();
    expect(json(r)).toEqual({
      error: `El filtro supera las ${TOPE} filas que admite una exportación. Acota el rango o los filtros y vuelve a intentarlo.`,
      codigo: 'export_demasiado_grande',
      tope: TOPE,
    });
    expect(m.orden).toEqual([]);
    expect(m.logPiiAccessOrThrow).not.toHaveBeenCalled();
    expect(m.logPiiAccess).toHaveBeenCalledTimes(1);
    expect(m.logPiiAccess.mock.calls[0]![1]).toEqual({
      resourceTipo: 'ia_consumo_log',
      resourceId: null,
      accion: 'search',
      camposAccedidos: COLUMNAS_DEL_ESQUEMA,
      motivo: 'filas=0 resultado=export_demasiado_grande filtros_pii=placa',
    });
    // La clave del filtro sí, el valor nunca.
    expect(JSON.stringify(m.logPiiAccess.mock.calls.map(([, opciones]) => opciones))).not.toContain(PLACA);
  });
});

describe('auditoría antes del primer byte (B-12)', () => {
  it('la auditoría `export` (filas, campos = columnas exportadas) se escribe antes de armar el fichero', async () => {
    kdb.when.select(TABLA, filas(2));
    const r = await exportar(await buildApp(), cuerpo({ filtros: { usuario: 'ana@ejemplo.co', placa: PLACA } }));
    expect(r.status).toBe(200);
    expect(m.orden).toEqual(['auditoria', 'csv']);
    expect(m.logPiiAccess).not.toHaveBeenCalled();
    expect(m.logPiiAccessOrThrow).toHaveBeenCalledTimes(1);
    expect(m.logPiiAccessOrThrow.mock.calls[0]![1]).toEqual({
      resourceTipo: 'ia_consumo_log',
      resourceId: null,
      accion: 'export',
      camposAccedidos: COLUMNAS_DEL_ESQUEMA,
      motivo: 'filas=2 filtros_pii=usuario,placa',
    });
    expect(JSON.stringify(m.logPiiAccessOrThrow.mock.calls.map(([, opciones]) => opciones))).not.toContain('ana@ejemplo.co');
  });

  it('si la auditoría falla: 503 `auditoria_no_disponible`, sin cabeceras de fichero y sin armar el CSV', async () => {
    kdb.when.select(TABLA, filas(2));
    m.logPiiAccessOrThrow.mockRejectedValue(new m.PiiAccessLogError('no se pudo registrar el acceso a datos personales'));
    const r = await exportar(await buildApp(), cuerpo({ filtros: { placa: PLACA } }));
    expect(r.status).toBe(503);
    expect(r.headers['content-type']).toContain('application/json');
    expect(r.headers['content-disposition']).toBeUndefined();
    expect(json(r)).toEqual({ error: MENSAJES_IA.auditoria_no_disponible, codigo: 'auditoria_no_disponible' });
    expect(m.orden).toEqual([]);
    // El log dice el código y nada del filtro.
    const logs = JSON.stringify(Object.values(m.log).flatMap((f) => f.mock.calls));
    expect(logs).toContain('auditoria_no_disponible');
    expect(logs).not.toContain(PLACA);
  });
});

describe('metadatos y error (B-13)', () => {
  it('`metadatos` va como JSON compacto y `error_mensaje` en su columna', async () => {
    kdb.when.select(TABLA, [fila(1, { metadatos: { cache: 'hit', n: 1, lista: [1, 2] }, errorMensaje: 'falló; reintentar' })]);
    const tabla = tablaDe(await exportar(await buildApp()));
    expect(celda(tabla, 1, 'metadatos')).toBe('{"cache":"hit","n":1,"lista":[1,2]}');
    expect(celda(tabla, 1, 'error_mensaje')).toBe('falló; reintentar');
  });

  it('con 4 096 caracteres el JSON va entero; con 4 097, los primeros 4 096 y la marca `…[recortado]`', () => {
    const relleno = (n: number) => ({ t: 'x'.repeat(n - '{"t":""}'.length) });
    const justo = metadatosCsv(relleno(4_096));
    expect(justo).toHaveLength(4_096);
    expect(justo).not.toContain(MARCA_RECORTE);
    const json4097 = JSON.stringify(relleno(4_097));
    expect(metadatosCsv(relleno(4_097))).toBe(`${json4097.slice(0, 4_096)}…[recortado]`);
    expect(MARCA_RECORTE).toBe('…[recortado]');
    expect(metadatosCsv(null)).toBeNull();
  });

  it('el recorte cuenta caracteres, no unidades UTF-16: no recorta de más ni parte un emoji', () => {
    // 3 008 caracteres (6 008 unidades UTF-16): cabe, va entero.
    const cabe = { t: '😀'.repeat(3_000) };
    expect(metadatosCsv(cabe)).toBe(JSON.stringify(cabe));
    // 5 008 caracteres: se recorta a 4 096 caracteres completos.
    const celdaRecortada = metadatosCsv({ t: '😀'.repeat(5_000) })!;
    expect(celdaRecortada.endsWith(MARCA_RECORTE)).toBe(true);
    expect(Array.from(celdaRecortada.slice(0, -MARCA_RECORTE.length))).toHaveLength(4_096);
    expect(celdaRecortada).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it('en el CSV, el metadato grande llega recortado y marcado', async () => {
    kdb.when.select(TABLA, [fila(1, { metadatos: { t: 'y'.repeat(5_000) } })]);
    const valor = celda(tablaDe(await exportar(await buildApp())), 1, 'metadatos')!;
    expect(valor.endsWith('…[recortado]')).toBe(true);
    expect(Array.from(valor)).toHaveLength(4_096 + Array.from('…[recortado]').length);
  });
});

describe('fechas y costo (B-14, B-15)', () => {
  it('`fecha_inicio` y `fecha_fin` en hora de Colombia, `YYYY-MM-DD HH:mm:ss`; el costo con coma y seis decimales', async () => {
    kdb.when.select(TABLA, [fila(1)]);
    const tabla = tablaDe(await exportar(await buildApp()));
    expect(celda(tabla, 1, 'fecha_inicio')).toBe('2026-11-20 15:00:00');
    expect(celda(tabla, 1, 'fecha_fin')).toBe('2026-11-20 15:00:02');
    expect(celda(tabla, 1, 'costo_usd_estimado')).toBe('0,000100');
  });

  it('la medianoche de Colombia es 00, no 24, y el día cambia a las 05:00 UTC', () => {
    expect(instanteColombiaCsv(new Date('2026-11-21T04:59:59Z'))).toBe('2026-11-20 23:59:59');
    expect(instanteColombiaCsv(new Date('2026-11-21T05:00:00Z'))).toBe('2026-11-21 00:00:00');
    expect(instanteColombiaCsv(null)).toBeNull();
  });
});

describe('límite de exportación (B-16)', () => {
  it('5 exportaciones por minuto pasan y la sexta responde 429 con no-store', async () => {
    const app = await buildApp();
    const quien = 9_002;
    for (let i = 1; i <= 5; i++) expect((await exportar(app, cuerpo(), '', quien)).status, `exportación ${i}`).toBe(200);
    const bloqueada = await exportar(app, cuerpo(), '', quien);
    expect(bloqueada.status).toBe(429);
    expect(json(bloqueada).error).toBe('Demasiadas consultas seguidas. Espera un minuto.');
    expect(bloqueada.headers['cache-control']).toBe('no-store');
  });
});

describe('guardas (B-21)', () => {
  it('con `ia_consumo.registros.exportar` y sin `ia_consumo.registros.ver`: 403 con `funcion` = ver, sin leer ni auditar', async () => {
    m.concedidas.delete('ia_consumo.registros.ver');
    const r = await exportar(await buildApp());
    expect(r.status).toBe(403);
    expect(json(r).funcion).toBe('ia_consumo.registros.ver');
    expect(consultas).toHaveLength(0);
    expect(m.logPiiAccessOrThrow).not.toHaveBeenCalled();
  });

  it('con ver y sin exportar: 403 con `funcion` = exportar', async () => {
    m.concedidas.delete('ia_consumo.registros.exportar');
    const r = await exportar(await buildApp());
    expect(r.status).toBe(403);
    expect(json(r).funcion).toBe('ia_consumo.registros.exportar');
    expect(consultas).toHaveLength(0);
  });
});

describe('ventana y cuerpo (B-22)', () => {
  it('`desde` anterior a la ventana: 400 `fuera_de_ventana`, sin leer y sin auditoría', async () => {
    const desde = sumarDias(ventana.desde, -1);
    const r = await exportar(await buildApp(), { desde, hasta: sumarDias(desde, 5) });
    expect(r.status).toBe(400);
    expect(json(r)).toEqual({ error: mensajeFueraDeVentana(ventana.desde, ventana.meses), codigo: 'fuera_de_ventana' });
    expect(consultas).toHaveLength(0);
    expect(m.logPiiAccessOrThrow).not.toHaveBeenCalled();
    expect(m.logPiiAccess).not.toHaveBeenCalled();
  });

  it('el mismo rango que la búsqueda: más de 31 días es 400, y la consulta va acotada al rango pedido', async () => {
    const app = await buildApp();
    const amplio = await exportar(app, { desde: sumarDias(hoy, -31), hasta: hoy });
    expect(json(amplio).codigo).toBe('rango_demasiado_amplio');
    const r = await exportar(app, cuerpo());
    expect(r.status).toBe(200);
    const where = dialecto.sqlToQuery(consultas[0]!.where as never);
    expect(where.sql).toContain('"ia_consumo_log"."fecha_inicio" >=');
    expect(where.params).toEqual(expect.arrayContaining([sumarDias(hoy, -6), hoy]));
  });

  it('un cursor, una clave de más o una query string son 400 `datos_invalidos`, sin leer', async () => {
    const app = await buildApp();
    for (const r of [
      await exportar(app, cuerpo({ cursor: 'abc' })),
      await exportar(app, cuerpo({ extra: 1 })),
      await exportar(app, cuerpo(), '?placa=ABC123'),
    ]) {
      expect(r.status).toBe(400);
      expect(json(r)).toEqual({ error: MENSAJES_IA.datos_invalidos, codigo: 'datos_invalidos' });
    }
    expect(consultas).toHaveLength(0);
  });
});

// Al final: recarga el módulo de entorno con `vi.resetModules()`.
describe('IA_CONSUMO_EXPORT_MAX_FILAS (B-17)', () => {
  const ENV = '../../../src/config/env.js';
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sin valor o vacía vale 2 000 (`TOPE_EXPORT_POR_DEFECTO`); 1 y 20 000 son válidos', async () => {
    expect(TOPE_EXPORT_POR_DEFECTO).toBe(2000);
    for (const [valor, esperado] of [[undefined, 2000], ['', 2000], ['1', 1], ['20000', 20_000]] as const) {
      vi.resetModules();
      if (valor === undefined) delete process.env.IA_CONSUMO_EXPORT_MAX_FILAS; else vi.stubEnv('IA_CONSUMO_EXPORT_MAX_FILAS', valor);
      const { env } = await vi.importActual<typeof import('../../../src/config/env.js')>(ENV);
      expect(env.IA_CONSUMO_EXPORT_MAX_FILAS, String(valor)).toBe(esperado);
    }
  });

  it('0, 20 001 o un texto hacen fallar el arranque', async () => {
    const motivos: [string, RegExp][] = [
      ['0', /Too small: expected number to be >=1/],
      ['20001', /Too big: expected number to be <=20000/],
      ['abc', /Invalid input: expected number, received NaN/],
    ];
    for (const [valor, motivo] of motivos) {
      vi.resetModules();
      vi.stubEnv('IA_CONSUMO_EXPORT_MAX_FILAS', valor);
      await expect(vi.importActual(ENV), valor).rejects.toThrow(motivo);
    }
  });

  it('está en `.env.example`, junto a la ventana del visor', () => {
    const ejemplo = readFileSync(join(__dirname, '../../../.env.example'), 'utf8');
    expect(ejemplo).toMatch(/^IA_CONSUMO_EXPORT_MAX_FILAS=2000$/m);
    expect(ejemplo.indexOf('IA_CONSUMO_EXPORT_MAX_FILAS')).toBeGreaterThan(ejemplo.indexOf('IA_CONSUMO_VISOR_VENTANA_MESES='));
  });
});
