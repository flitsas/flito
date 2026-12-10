// Épica #14682 (ADR-0058, bloque B3) — EXCEL de la torre del cliente:
//   · público `POST /api/public/torre-cliente/exportar` (libro completo, RN-9) y `POST /detalle/exportar` (el corte);
//   · Administrador `POST /api/flito/torre-cliente/companias/:clienteId/exportar` (el mismo libro desde la ficha).
// Rutas reales sobre `createApp()` + composición real del tablero, del libro y del detalle (fragmentos reales de la
// Torre, `pii-audit` real, `authMiddleware` y `exigirFuncion` reales). Se sustituyen: el enlace (`repoEnlaces`), la
// concesión, la existencia de datos, los umbrales, la transacción de la Torre (`enTorre` con un ejecutor que anota el
// SQL y devuelve filas fijas) y el CÁLCULO de cada bloque (`calculosBloque`, con DTO del contrato).
// Cubre: RN-9 (mismas cifras que `/consultar`), hojas y nombre del archivo, «Por compañía» solo si es cabeza, sin
// dinero/correo/cédula, `textoSeguro`, `pii_access_log` `export` sin token ni placa y falla cerrado (503 sin archivo),
// 422 por tope de filas, un bloque con error → 503, 404 uniforme (desconocido, inactiva, cliente desactivado),
// `.strict()`, rango > 24 meses → 400, 429 montado, cabeceras públicas y el Excel del corte. Admin: 403 sin la función,
// 404 cliente inexistente, descarga con el enlace inactivo o sin enlace, rango > 24 meses → 400.
import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { SQL } from 'drizzle-orm';
import {
  HOJAS_LIBRO_TORRE_CLIENTE, MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE, MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE, TOPES_TORRE,
  type CifraTorreCliente, type FilaTablaTorreCliente,
} from '@operaciones/shared-types';
import { testToken } from '../helpers/auth.js';

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), execute: vi.fn(), transaction: vi.fn() },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const freno = vi.hoisted(() => ({ publico: false, admin: false }));
vi.mock('../../src/shared/middleware/rateLimiter.js', async (orig) => {
  const real = await orig<typeof import('../../src/shared/middleware/rateLimiter.js')>();
  const pasa = (_req: unknown, _res: unknown, next: () => void) => next();
  type Res = { status: (n: number) => { json: (b: unknown) => void } };
  const frenable = (clave: 'publico' | 'admin') => (_req: unknown, res: Res, next: () => void) =>
    (freno[clave] ? res.status(429).json({ error: 'Hizo muchas descargas seguidas.' }) : next());
  return {
    ...real, apiLimiter: pasa, torreClienteConsultaLimiter: pasa, torreClienteDetalleLimiter: pasa,
    torreClienteExportLimiter: frenable('publico'), torreExportLimiter: frenable('admin'),
  };
});
const motor = vi.hoisted(() => ({ total: 2, vacio: false, sql: [] as string[], params: [] as unknown[][] }));
vi.mock('../../src/modules/flito-torre/flito-torre.metricas.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-torre/flito-torre.metricas.service.js')>();
  const { PgDialect: D } = await import('drizzle-orm/pg-core');
  const d = new D();
  const q = async (s: SQL) => {
    const { sql: texto, params } = d.sqlToQuery(s);
    motor.sql.push(texto);
    motor.params.push(params);
    if (motor.vacio) return /count\(\*\)::int AS n/.test(texto) && !/LIMIT/.test(texto) ? [{ n: 0 }] : [];
    if (/count\(\*\)::int AS n/.test(texto) && !/LIMIT/.test(texto)) return [{ n: motor.total }];
    if (/FROM "clients"/.test(texto)) return [{ id: 51, name: 'Hija Uno' }];
    return [
      {
        __id: '1', __tramite: '1', placa: 'ABC123', tipo_tramite: 'Traspaso', organismo: '05001', compania: 51, estado: 'Asignado',
        dias_en_estado: 4, creado_en: new Date('2026-11-02T15:00:00Z'), aprobado_en: null, gestor: '=HIPERVINCULO("x")',
        correo_gestor: 'gestor@correo.co', valor: 123456, cedula_propietario: '1020304050',
      },
      { __id: '2', __tramite: '2', placa: 'XYZ987', tipo_tramite: null, organismo: null, compania: null, estado: null, dias_en_estado: 0, gestor: null },
    ];
  };
  return { ...real, enTorre: async (fn: (x: unknown) => Promise<unknown>) => fn(q) };
});
vi.mock('../../src/modules/flito-torre/flito-torre.umbrales.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-torre/flito-torre.umbrales.service.js')>();
  return {
    ...real,
    valoresUmbrales: vi.fn().mockResolvedValue({
      dias_borrador_abandonado: 5, dias_respuesta_ot: 2, dias_soat_por_vencer: 30, horas_soat_impuesto_sin_soporte: 24,
    }),
  };
});
const jer = vi.hoisted(() => ({ companiasDeConcesion: vi.fn() }));
vi.mock('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js')>();
  return { ...real, companiasDeConcesion: jer.companiasDeConcesion };
});

const { db } = await import('../../src/db/client.js');
const { repoEnlaces } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.enlace.service.js');
const { repoTorreCliente } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.tablero.service.js');
const { calculosBloque } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.bloques.js');
type EntornoTablero = import('../../src/modules/flito-torre-cliente/flito-torre-cliente.bloques.js').EntornoTablero;
const { createApp } = await import('../../src/app.js');
const app = createApp();

const BASE = '/api/public/torre-cliente';
const token = (c: string) => c.repeat(43);
const T_SOLO = token('A');
const T_CABEZA = token('B');
const T_INACTIVO = token('D');
const T_DESACTIVADO = token('E');
const T_DESCONOCIDO = token('G');
const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
const ENLACES: Record<string, { clienteId: number; activa: boolean; clienteActivo: boolean }> = {
  [sha(T_SOLO)]: { clienteId: 42, activa: true, clienteActivo: true },
  [sha(T_CABEZA)]: { clienteId: 50, activa: true, clienteActivo: true },
  [sha(T_INACTIVO)]: { clienteId: 42, activa: false, clienteActivo: true },
  [sha(T_DESACTIVADO)]: { clienteId: 42, activa: true, clienteActivo: false },
};
const CONCESIONES: Record<number, { esCabeza: boolean; companias: { id: number; nombre: string }[] }> = {
  42: { esCabeza: false, companias: [{ id: 42, nombre: 'Cliente Solo' }] },
  50: { esCabeza: true, companias: [{ id: 50, nombre: 'Cabeza Concesión' }, { id: 51, nombre: 'Hija Uno' }] },
  // Razón social con acentos, puntos, comillas, `;` y saltos de línea: el nombre del archivo del admin sale en slug ASCII.
  77: { esCabeza: false, companias: [{ id: 77, nombre: 'Transportes Démo S.A.S. "=x";\r\nfilename=otro' }] },
};

// ── DTO de cada bloque (contrato público); las cifras dependen del entorno para que RN-9 no sea trivial ───────────
const c = (valor: number): CifraTorreCliente => ({ valor, detalle: null });
const base = (e: EntornoTablero) => Number(e.rango.desde.slice(8, 10)) * 10 + e.alc.companias.length;
const fila = (clave: string | null, etiqueta: string, n: number): FilaTablaTorreCliente =>
  ({ clave, etiqueta, creados: c(n), hoy: c(1), aprobados: c(Math.floor(n / 2)) });
const tabla = (filas: FilaTablaTorreCliente[]) => ({ filas, otros: null, total: fila(null, 'Total', filas.reduce((s, f) => s + f.creados.valor, 0)) });
const BLOQUES: Record<string, (e: EntornoTablero) => unknown> = {
  alertas: () => [{
    clave: 'retenido', etiqueta: 'Trámites retenidos', frase: '3 trámites retenidos', definicion: 'Detenidos por novedad.',
    umbral: null, severidad: 'critico', ...c(3),
  }],
  indicadores: (e) => ({
    agrupacion: 'dia',
    creados: { ...c(base(e)), anterior: 10, variacionPct: 50, serie: [] },
    aprobados: { ...c(base(e) - 5), anterior: 8, variacionPct: 25, serie: [] },
    tasaAprobacion: { pct: 61.5, anteriorPct: 50, numerador: c(8), denominador: c(13), radicados: c(11), serie: [] },
    tiempoAprobacion: { medianaDias: 4.5, p90Dias: 9, anteriorMedianaDias: 5, base: c(8), serie: [] },
    enCurso: { total: c(7), porEstado: [{ clave: 'Asignado', etiqueta: 'Asignado', n: c(7) }] },
  }),
  tendencia: () => ({ agrupacion: 'dia', puntos: [{ clave: '2026-11-15', etiqueta: '15 nov', parcial: false, creados: c(4), aprobados: c(2) }] }),
  avance: () => ({ pasos: [{ paso: 'creado', n: c(13), pct: 100 }, { paso: 'radicado', n: c(11), pct: 84.6 }, { paso: 'aprobado', n: c(8), pct: 61.5 }] }),
  antiguedad: () => ({ total: c(7), tramos: [{ tramo: '0_7', etiqueta: '0 a 7 días', n: c(7), pct: 100 }] }),
  porOrganismo: (e) => {
    const org = (f: FilaTablaTorreCliente) => ({ ...f, pctRechazo: 10, rechazados: c(1), medianaDiasRespuesta: 3 });
    const t = tabla([fila('05001', 'Medellín', base(e))]);
    return { filas: t.filas.map(org), otros: null, total: org(t.total) };
  },
  porGestor: () => tabla([fila('=HIPERVINCULO("x")', '=HIPERVINCULO("x")', 5)]),
  porEstado: () => tabla([fila('Asignado', 'Asignado', 5)]),
  porTipo: () => tabla([fila('Traspaso', 'Traspaso', 5)]),
  porCompania: () => tabla([fila('50', 'Cabeza Concesión', 3), fila('51', 'Hija Uno', 2)]),
  soat: () => ({ pagados: c(4), vigencia: { vigente: c(3), sinRegistro: c(1), noVerificado: c(0) }, porVencer: c(2), porVencerPorSemana: [{ semana: '2026-11-16', n: c(2) }] }),
  impuestos: () => ({ porEstado: [{ estado: 'pagado', etiqueta: 'Pagado', n: c(2) }], novedades: { diferenciaValor: c(1), direccion: c(0) } }),
  derechos: () => ({ pagados: c(5), conSoporte: c(3), sinSoporte: c(2) }),
};
const NOMBRES_BLOQUE = Object.keys(calculosBloque) as (keyof typeof calculosBloque)[];

let filasPii: Record<string, unknown>[];
let fallaPii: boolean;
let bloqueConError: string | null;

beforeEach(() => {
  vi.restoreAllMocks();
  motor.total = 2;
  motor.vacio = false;
  motor.sql = [];
  motor.params = [];
  freno.publico = false;
  freno.admin = false;
  filasPii = [];
  fallaPii = false;
  bloqueConError = null;
  vi.spyOn(repoEnlaces, 'buscarPorHash').mockImplementation(async (hash) => {
    const e = ENLACES[hash];
    return e ? { enlaceId: `00000000-0000-4000-8000-${String(e.clienteId).padStart(12, '0')}`, ...e } : null;
  });
  jer.companiasDeConcesion.mockReset();
  jer.companiasDeConcesion.mockImplementation(async (id: number) => CONCESIONES[id] ?? { esCabeza: false, companias: [] });
  vi.spyOn(repoTorreCliente, 'tieneDatos').mockResolvedValue(true);
  for (const n of NOMBRES_BLOQUE) {
    vi.spyOn(calculosBloque, n).mockImplementation((async (_q: unknown, e: EntornoTablero) => {
      if (bloqueConError === n) throw new Error('fallo de Postgres');
      return BLOQUES[n]!(e);
    }) as never);
  }
  vi.mocked(db.insert).mockImplementation((() => ({
    values: async (v: Record<string, unknown>) => {
      if (fallaPii) throw new Error('pii_access_log no disponible');
      filasPii.push(v);
    },
  })) as never);
});

const binario = (res: NodeJS.ReadableStream, cb: (e: Error | null, body: Buffer) => void) => {
  const partes: Buffer[] = [];
  res.on('data', (x: Buffer) => partes.push(x));
  res.on('end', () => cb(null, Buffer.concat(partes)));
};
const exportar = (body: object) => request(app).post(`${BASE}/exportar`).send(body).buffer(true).parse(binario);
const exportarDetalle = (body: object) => request(app).post(`${BASE}/detalle/exportar`).send(body).buffer(true).parse(binario);
const libroDe = async (buf: Buffer) => { const l = new ExcelJS.Workbook(); await l.xlsx.load(buf as unknown as ArrayBuffer); return l; };
const nombresHojas = (l: ExcelJS.Workbook) => l.worksheets.map((w) => w.name);
const cabeceras = (l: ExcelJS.Workbook, hoja: string) => (l.getWorksheet(hoja)!.getRow(1).values as unknown[]).filter(Boolean);
/** Fila (como objeto encabezado → valor) cuya primera celda es `concepto`. */
function filaDe(l: ExcelJS.Workbook, hoja: string, concepto: string): Record<string, unknown> {
  const h = l.getWorksheet(hoja)!;
  const cab = h.getRow(1).values as unknown[];
  let salida: Record<string, unknown> | null = null;
  h.eachRow((r, i) => {
    if (i > 1 && r.getCell(1).value === concepto) {
      const o: Record<string, unknown> = {};
      for (let j = 1; j < cab.length; j++) o[String(cab[j])] = r.getCell(j).value;
      salida = o;
    }
  });
  if (!salida) throw new Error(`sin fila «${concepto}» en «${hoja}»`);
  return salida;
}
const json = (r: request.Response) => JSON.parse((r.body as Buffer).toString('utf8'));
function cabecerasPublicas(r: request.Response) {
  expect(r.headers['cache-control']).toBe('no-store');
  expect(r.headers['referrer-policy']).toBe('no-referrer');
  expect(r.headers['x-robots-tag']).toBe('noindex, nofollow');
}

describe('POST /exportar — libro completo (RN-9)', () => {
  it('mismas cifras que `/consultar` con el mismo rango', async () => {
    const rango = { desde: '2026-11-15', hasta: '2026-11-30' };
    const vista = await request(app).post(`${BASE}/consultar`).send({ token: T_CABEZA, ...rango });
    expect(vista.status).toBe(200);
    const b = vista.body.bloques;
    const r = await exportar({ token: T_CABEZA, ...rango });
    expect(r.status).toBe(200);
    const l = await libroDe(r.body);
    expect(filaDe(l, 'Indicadores', 'Trámites creados').Periodo).toBe(b.indicadores.datos.creados.valor);
    expect(filaDe(l, 'Indicadores', 'Trámites aprobados').Periodo).toBe(b.indicadores.datos.aprobados.valor);
    expect(filaDe(l, 'Indicadores', 'Tasa de aprobación %').Periodo).toBe(b.indicadores.datos.tasaAprobacion.pct);
    expect(filaDe(l, 'Por organismo', 'Medellín').Creados).toBe(b.porOrganismo.datos.filas[0].creados.valor);
    expect(filaDe(l, 'Por compañía', 'Hija Uno').Creados).toBe(b.porCompania.datos.filas[1].creados.valor);
    expect(filaDe(l, 'Derechos de tránsito', 'Sin soporte de pago').Valor).toBe(b.derechos.datos.sinSoporte.valor);
    expect(filaDe(l, 'Alertas', 'Trámites retenidos').Cantidad).toBe(b.alertas.datos[0].valor);
    // 15 × 10 + 2 compañías: la cifra depende del rango y del alcance que recibió el bloque.
    expect(b.indicadores.datos.creados.valor).toBe(152);
  });

  it('cabeza: todas las hojas en orden, nombre sin la compañía, cabeceras públicas', async () => {
    const r = await exportar({ token: T_CABEZA, desde: '2026-11-01', hasta: '2026-11-20' });
    expect(r.status).toBe(200);
    cabecerasPublicas(r);
    expect(r.headers['content-type']).toContain('spreadsheetml');
    expect(r.headers['content-disposition']).toBe('attachment; filename="torre-cliente-2026-11-01_2026-11-20.xlsx"');
    expect(r.headers['content-disposition']).not.toMatch(/Cabeza|Concesi/i);
    const l = await libroDe(r.body);
    expect(nombresHojas(l)).toEqual([...HOJAS_LIBRO_TORRE_CLIENTE]);
    expect(cabeceras(l, 'Detalle de trámites')).toContain('Compañía');
  });

  it('compañía sola: sin «Por compañía» y sin columna de compañía en el detalle', async () => {
    const r = await exportar({ token: T_SOLO, desde: '2026-11-01', hasta: '2026-11-20' });
    expect(r.status).toBe(200);
    const l = await libroDe(r.body);
    expect(nombresHojas(l)).toEqual(HOJAS_LIBRO_TORRE_CLIENTE.filter((h) => h !== 'Por compañía'));
    expect(cabeceras(l, 'Detalle de trámites')).not.toContain('Compañía');
  });

  it('sin dinero, correo ni cédula en ninguna hoja; «Detalle de trámites» con las columnas públicas', async () => {
    const r = await exportar({ token: T_CABEZA, desde: '2026-11-01', hasta: '2026-11-20' });
    const l = await libroDe(r.body);
    expect(cabeceras(l, 'Detalle de trámites')).toEqual(
      ['Placa', 'Tipo de trámite', 'Organismo de tránsito', 'Compañía', 'Estado', 'Días en el estado', 'Creado', 'Aprobado', 'Gestor'],
    );
    const todo = l.worksheets.flatMap((w) => {
      const v: string[] = [];
      w.eachRow((row) => row.eachCell((cell) => v.push(String(cell.value))));
      return v;
    }).join('|');
    expect(todo).not.toMatch(/gestor@correo\.co|123456|1020304050/);
    const encabezados = l.worksheets.flatMap((w) => cabeceras(l, w.name).map(String));
    expect(encabezados.filter((h) => /correo|c[eé]dula|propietario|dinero|precio|tarifa|COP|\$/i.test(h))).toEqual([]);
    // El SQL del detalle se recortó a las columnas públicas antes de consultar.
    const lista = motor.sql.find((s) => /LIMIT/.test(s))!;
    expect(lista).not.toMatch(/"(valor|correo_gestor|cedula[a-z_]*)"/);
  });

  it('`textoSeguro`: una celda de texto que empieza por «=» no sale como fórmula', async () => {
    const r = await exportar({ token: T_SOLO, desde: '2026-11-01', hasta: '2026-11-20' });
    const l = await libroDe(r.body);
    const gestor = filaDe(l, 'Por gestor', `'=HIPERVINCULO("x")`);
    expect(gestor.Creados).toBe(5);
    const det = l.getWorksheet('Detalle de trámites')!;
    const colGestor = (det.getRow(1).values as unknown[]).indexOf('Gestor');
    expect(det.getRow(2).getCell(colGestor).value).toBe(`'=HIPERVINCULO("x")`);
    l.worksheets.forEach((w) => w.eachRow((row) => row.eachCell((cell) => expect(cell.formula).toBeUndefined())));
  });

  it('`pii_access_log`: una fila `export` sin usuario, sin token y sin placa, ANTES del archivo', async () => {
    const r = await exportar({ token: T_SOLO, desde: '2026-11-01', hasta: '2026-11-20' });
    expect(r.status).toBe(200);
    expect(filasPii).toHaveLength(1);
    expect(filasPii[0]).toMatchObject({
      userId: null, userRole: null, resourceTipo: 'flito_tramite', resourceId: 42, accion: 'export',
      motivo: 'Enlace público torre cliente · creados · filas=2/2',
    });
    const texto = JSON.stringify(filasPii[0]);
    expect(texto).not.toContain(T_SOLO);
    expect(texto).not.toMatch(/ABC123|XYZ987/);
  });

  it('si `pii_access_log` no se escribe: 503 sin archivo (falla cerrado)', async () => {
    fallaPii = true;
    const r = await exportar({ token: T_SOLO, desde: '2026-11-01', hasta: '2026-11-20' });
    expect(r.status).toBe(503);
    expect(r.headers['content-disposition']).toBeUndefined();
    expect(json(r)).toEqual({ error: MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE, motivo: 'no_disponible' });
  });

  it('más de `FILAS_DETALLE_EXPORTAR_MAX` filas en el detalle → 422 «acorte el periodo», sin archivo ni registro', async () => {
    motor.total = TOPES_TORRE.FILAS_DETALLE_EXPORTAR_MAX + 1;
    const r = await exportar({ token: T_SOLO, desde: '2026-11-01', hasta: '2026-11-20' });
    expect(r.status).toBe(422);
    expect(json(r)).toMatchObject({ motivo: 'FILAS_EXCEDIDAS' });
    expect(json(r).error).toMatch(/Acorte el periodo/);
    expect(r.headers['content-disposition']).toBeUndefined();
    expect(filasPii).toHaveLength(0);
  });

  it('periodo sin registros: el libro sale con TODAS las hojas, vacías y con encabezados (no es un error)', async () => {
    motor.vacio = true;
    vi.mocked(repoTorreCliente.tieneDatos).mockResolvedValue(false);
    const r = await exportar({ token: T_CABEZA, desde: '2026-11-01', hasta: '2026-11-20' });
    expect(r.status).toBe(200);
    const l = await libroDe(r.body);
    expect(nombresHojas(l)).toEqual([...HOJAS_LIBRO_TORRE_CLIENTE]);
    for (const w of l.worksheets) {
      expect(cabeceras(l, w.name).length, w.name).toBeGreaterThan(0);
      if (w.name !== 'Definiciones') expect(w.actualRowCount, w.name).toBe(1);
    }
    expect(filasPii[0]).toMatchObject({ accion: 'export', motivo: 'Enlace público torre cliente · creados · filas=0/0' });
  });

  it('un bloque con error → 503: el libro no se entrega a medias', async () => {
    bloqueConError = 'soat';
    const r = await exportar({ token: T_SOLO, desde: '2026-11-01', hasta: '2026-11-20' });
    expect(r.status).toBe(503);
    expect(r.headers['content-disposition']).toBeUndefined();
    expect(filasPii).toHaveLength(0);
  });

  it('404 uniforme: desconocido, mal formado, torre inactiva y cliente desactivado (mismo cuerpo y cabeceras)', async () => {
    const respuestas = [
      await exportar({ token: T_DESCONOCIDO }), await exportar({ token: 'corto' }),
      await exportar({ token: T_INACTIVO }), await exportar({ token: T_DESACTIVADO }),
      await exportarDetalle({ token: T_INACTIVO, origen: 'creados' }), await exportarDetalle({ token: T_DESACTIVADO, origen: 'creados' }),
    ];
    for (const r of respuestas) {
      expect(r.status).toBe(404);
      expect(json(r)).toEqual({ error: MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE });
      cabecerasPublicas(r);
    }
    expect(filasPii).toHaveLength(0);
  });

  it('`.strict()`: `companiaIds` o `pagina` en el body → 400; rango > 24 meses → 400 `RANGO_EXCEDIDO`', async () => {
    expect((await exportar({ token: T_SOLO, companiaIds: [99] })).status).toBe(400);
    expect((await exportarDetalle({ token: T_SOLO, origen: 'creados', pagina: 1, tamano: 25 })).status).toBe(400);
    const r = await exportar({ token: T_SOLO, desde: '2023-01-01', hasta: '2026-11-20' });
    expect(r.status).toBe(400);
    expect(json(r).motivo).toBe('RANGO_EXCEDIDO');
  });

  it('rango > 24 meses con un token desconocido → 400 `RANGO_EXCEDIDO` sin resolver el token (no es oráculo de existencia)', async () => {
    const r = await exportar({ token: T_DESCONOCIDO, desde: '2023-01-01', hasta: '2026-11-20' });
    expect(r.status).toBe(400);
    expect(json(r).motivo).toBe('RANGO_EXCEDIDO');
    expect(repoEnlaces.buscarPorHash).not.toHaveBeenCalled();
    expect(filasPii).toHaveLength(0);
  });

  it('429: `torreClienteExportLimiter` está montado en las dos rutas de exportación', async () => {
    freno.publico = true;
    expect((await exportar({ token: T_SOLO })).status).toBe(429);
    expect((await exportarDetalle({ token: T_SOLO, origen: 'creados' })).status).toBe(429);
    expect(filasPii).toHaveLength(0);
  });
});

describe('POST /detalle/exportar — Excel del corte', () => {
  it('reusa el Excel del detalle con solo columnas públicas, registro `export` y nombre sin placa ni compañía', async () => {
    const r = await exportarDetalle({ token: T_CABEZA, origen: 'creados', corte: { dimension: 'organismo', valor: '05001' }, desde: '2026-11-01', hasta: '2026-11-20' });
    expect(r.status).toBe(200);
    cabecerasPublicas(r);
    expect(r.headers['content-disposition']).toMatch(/^attachment; filename="torre-detalle-creados-\d{8}\.xlsx"$/);
    const l = await libroDe(r.body);
    expect(nombresHojas(l)).toEqual(['Registros', 'Definición']);
    expect(cabeceras(l, 'Registros')).toEqual(
      ['Placa', 'Tipo de trámite', 'Organismo de tránsito', 'Compañía', 'Estado', 'Días en el estado', 'Creado', 'Aprobado', 'Gestor'],
    );
    expect(filaDe(l, 'Definición', 'Total de registros').Valor).toBe(2);
    expect(() => filaDe(l, 'Definición', 'Valor total')).toThrow();
    expect(filasPii).toHaveLength(1);
    expect(filasPii[0]).toMatchObject({ accion: 'export', resourceId: 50, motivo: 'Enlace público torre cliente · creados · organismo · filas=2/2' });
  });

  it('el Excel del corte respeta placa, valor del corte y rango del body', async () => {
    const r = await exportarDetalle({
      token: T_CABEZA, origen: 'creados', corte: { dimension: 'organismo', valor: '05001' }, placa: 'zzb',
      desde: '2026-10-03', hasta: '2026-11-17',
    });
    expect(r.status).toBe(200);
    const i = motor.sql.findIndex((s) => /LIMIT/.test(s));
    expect(i).toBeGreaterThanOrEqual(0);
    const [texto, params] = [motor.sql[i]!, motor.params[i]!];
    // Placa: prefijo en mayúsculas (el schema hace `toUpperCase`) por `LIKE`, nunca en el texto del SQL.
    expect(texto).toMatch(/LIKE/);
    expect(params).toContain('ZZB%');
    expect(texto).not.toContain('ZZB');
    // Corte: la columna de la dimensión filtra por su VALOR, que viaja como parámetro (no basta con el `motivo`).
    expect(texto).toMatch(/"organismo_codigo"::text IN \(\$\d+\)/);
    expect(params).toContain('05001');
    // Rango del body (no el mes en curso por defecto): sus dos extremos llegan como parámetros del listado.
    expect(params).toContain('2026-10-03');
    expect(params).toContain('2026-11-17');
    expect(filasPii[0]).toMatchObject({ motivo: 'Enlace público torre cliente · creados · organismo · filas=2/2' });
  });

  it('lista blanca: un corte que el origen no admite → 400 sin archivo ni registro', async () => {
    const r = await exportarDetalle({ token: T_SOLO, origen: 'alerta_retenido', corte: { dimension: 'gestor', valor: 'X' } });
    expect(r.status).toBe(400);
    expect(filasPii).toHaveLength(0);
  });

  it('422 por tope y 503 si `pii_access_log` falla', async () => {
    motor.total = TOPES_TORRE.FILAS_DETALLE_EXPORTAR_MAX + 1;
    expect((await exportarDetalle({ token: T_SOLO, origen: 'creados' })).status).toBe(422);
    motor.total = 2;
    fallaPii = true;
    const r = await exportarDetalle({ token: T_SOLO, origen: 'creados' });
    expect(r.status).toBe(503);
    expect(r.headers['content-disposition']).toBeUndefined();
  });
});

describe('POST /api/flito/torre-cliente/companias/:clienteId/exportar — Administrador', () => {
  const ADMIN = '/api/flito/torre-cliente/companias';
  const exportarAdmin = async (id: number, body: object, rol = 'admin') =>
    request(app).post(`${ADMIN}/${id}/exportar`).set('Authorization', `Bearer ${await testToken({ role: rol, sub: rol === 'admin' ? 7102 : 7101 })}`)
      .send(body).buffer(true).parse(binario);

  it('sin la función `clients.torre_cliente.gestionar` → 403; sin sesión → 401', async () => {
    expect((await exportarAdmin(50, {}, 'transito')).status).toBe(403);
    expect((await request(app).post(`${ADMIN}/50/exportar`).send({})).status).toBe(401);
    expect(jer.companiasDeConcesion).not.toHaveBeenCalled();
  });

  it('cliente inexistente o borrado → 404 `CLIENTE_NO_ENCONTRADO`', async () => {
    const r = await exportarAdmin(999, {});
    expect(r.status).toBe(404);
    expect(json(r)).toEqual({ error: 'CLIENTE_NO_ENCONTRADO' });
  });

  it('descarga el mismo libro aunque el enlace no exista o esté inactivo, con el alcance cabeza + hijas', async () => {
    const buscar = vi.spyOn(repoEnlaces, 'buscarPorHash');
    const r = await exportarAdmin(50, { desde: '2026-11-15', hasta: '2026-11-30' });
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['content-disposition']).toBe('attachment; filename="torre-cliente-cabeza-concesion-2026-11-15_2026-11-30.xlsx"');
    const l = await libroDe(r.body);
    expect(nombresHojas(l)).toEqual([...HOJAS_LIBRO_TORRE_CLIENTE]);
    expect(filaDe(l, 'Indicadores', 'Trámites creados').Periodo).toBe(152);
    expect(buscar).not.toHaveBeenCalled();
    expect(filasPii).toHaveLength(1);
    expect(filasPii[0]).toMatchObject({ userId: 7102, accion: 'export', resourceId: 50, motivo: 'Administrador · torre del cliente · creados · filas=2/2' });
  });

  it('torre nunca activada (sin enlace): descarga igual; el periodo por defecto es el mes en curso', async () => {
    const sinEnlace = vi.spyOn(repoEnlaces, 'buscarPorCliente').mockResolvedValue(null);
    const r = await exportarAdmin(42, {});
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toMatch(/^attachment; filename="torre-cliente-cliente-solo-\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.xlsx"$/);
    expect(nombresHojas(await libroDe(r.body))).toEqual(HOJAS_LIBRO_TORRE_CLIENTE.filter((h) => h !== 'Por compañía'));
    expect(sinEnlace).not.toHaveBeenCalled();
  });

  it('nombre del archivo: razón social en slug ASCII, sin acentos ni signos (`Content-Disposition` seguro)', async () => {
    const r = await exportarAdmin(77, { desde: '2026-12-01', hasta: '2026-12-09' });
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toBe('attachment; filename="torre-cliente-transportes-demo-sas-x-filename-otro-2026-12-01_2026-12-09.xlsx"');
  });

  it('periodo sin registros: el libro sale con las hojas vacías y sus encabezados', async () => {
    motor.vacio = true;
    vi.mocked(repoTorreCliente.tieneDatos).mockResolvedValue(false);
    const r = await exportarAdmin(42, { desde: '2026-11-01', hasta: '2026-11-20' });
    expect(r.status).toBe(200);
    const l = await libroDe(r.body);
    expect(cabeceras(l, 'Detalle de trámites')).toContain('Placa');
    expect(l.getWorksheet('Detalle de trámites')!.actualRowCount).toBe(1);
  });

  it('rango > 24 meses → 400 `RANGO_EXCEDIDO`; campos extra → 400; `pii_access_log` caído → 503 sin archivo', async () => {
    const r = await exportarAdmin(42, { desde: '2023-01-01', hasta: '2026-11-20' });
    expect(r.status).toBe(400);
    expect(json(r).motivo).toBe('RANGO_EXCEDIDO');
    expect((await exportarAdmin(42, { token: T_SOLO })).status).toBe(400);
    fallaPii = true;
    const caido = await exportarAdmin(42, {});
    expect(caido.status).toBe(503);
    expect(caido.headers['content-disposition']).toBeUndefined();
  });

  it('429: `torreExportLimiter` está montado detrás de la función', async () => {
    freno.admin = true;
    expect((await exportarAdmin(42, {})).status).toBe(429);
    expect((await exportarAdmin(42, {}, 'transito')).status).toBe(403);
  });
});
