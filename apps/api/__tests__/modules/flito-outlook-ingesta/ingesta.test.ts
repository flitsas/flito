// Épica #15147 (ADR-0066, PR 2) — el motor de la ingesta. Graph/Entra (módulo `.graph`) y `cargarLote` van mockeados; el acceso a datos
// (`repoIngesta`) lo sustituye una BD en memoria con las MISMAS reglas (las consultas reales se prueban en
// `__tests__/db/flito-outlook-ingesta.ingesta.pg.test.ts`). El cifrado es el real, con una llave de prueba.
//
// Mutantes nombrados (cada uno tiene su `it`):
//   · I-M1 no filtrar por remitente / aceptar «@dominio» como subcadena → «remitentePermitido» y «remitente no permitido».
//   · I-M2 marcar procesado ANTES de persistir (o todo el lote) → «fallo a mitad: solo se marca lo persistido».
//   · I-M3 avanzar last_poll_at ante un TRANSITORIO                   → «TRANSITORIO no pausa ni avanza».
//   · I-M4 reintentar una conexión pausada                            → «AUTH_REVOCADA pausa» + pg «conexionesDue».
//   · I-M5 re-cifrar la rotación con el mismo aad_nonce                → «rotación del refresh token».
//   · I-M6 no marcar el rechazo por el documento (o marcar NO_GUARDADO) → «rechazos definitivos por el documento (0392)».
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConexionDue } from '../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.ingesta.js';

vi.mock('../../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));

const lineas: unknown[][] = [];
const logMock = {
  info: (...a: unknown[]) => { lineas.push(a); }, warn: (...a: unknown[]) => { lineas.push(a); },
  error: (...a: unknown[]) => { lineas.push(a); }, debug: (...a: unknown[]) => { lineas.push(a); },
};
vi.mock('../../../src/shared/logger.js', () => ({ loggerFor: () => logMock, logger: logMock }));

const cfg = vi.hoisted(() => ({ configurada: true }));
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.oauth.js', async () => {
  const { OutlookNoConfiguradoError } = await import('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.errors.js');
  return { configOutlook: () => { if (!cfg.configurada) throw new OutlookNoConfiguradoError(); return {}; } };
});

const g = vi.hoisted(() => ({ refrescar: vi.fn(), mensajes: vi.fn(), adjuntos: vi.fn(), descargar: vi.fn() }));
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.graph.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  refrescarTokens: g.refrescar, listarMensajes: g.mensajes, listarAdjuntos: g.adjuntos, descargarAdjunto: g.descargar,
}));

const carga = vi.hoisted(() => ({ cargarLote: vi.fn() }));
vi.mock('../../../src/modules/flito-comprobantes/flito-comprobantes.carga.js', () => ({
  cargarLote: carga.cargarLote,
  DETALLE_FALLIDO: {
    NO_ADMITIDO: 'No es PDF ni imagen admitida', DEMASIADAS_PAGINAS: 'PDF de más de 150 páginas: pártelo',
    DANADO: 'El archivo está dañado o cifrado', PESO: 'Pesa más de 15 MB', NO_GUARDADO: 'No se pudo guardar el archivo',
  },
}));
const DANADO = 'El archivo está dañado o cifrado';

const { env } = await import('../../../src/config/env.js');
const I = await import('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.ingesta.js');
const { GraphIngestaError, MAX_BYTES_ADJUNTO } = await import('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.graph.js');
const { cifrarRefreshToken, descifrarRefreshToken } = await import('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.cifrado.js');

const USER = 7;
const TOKEN_ACCESO = 'AT-secreto-123';
const REFRESH = 'RT-secreto-456';
const ASUNTO = 'Comprobante de pago ASUNTO-RESERVADO';
const REMITENTE = 'ana@proveedor.com';
const INICIO = new Date('2026-12-17T15:00:00.000Z');

/** El presupuesto del latido se mide con el reloj real; los tests fijan `INICIO` en una fecha de mentira, así que no lo aplican. */
const ing = (c: ConexionDue, inicio: Date) => I.ingerirConexion(c, inicio, Number.POSITIVE_INFINITY);
const pdf = (marca: string): Buffer => Buffer.from(`%PDF-1.4\n${marca}\n`);
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

// ── BD en memoria ───────────────────────────────────────────────────────────────────────────────────────────────────
interface Estado {
  conexiones: ConexionDue[];
  usuario: I.UsuarioDueno | null;
  patrones: string[];
  procesados: Map<string, { hash: string; loteId: string | null; ids: string[] | null; resultado: 'cargado' | 'rechazado'; motivo: string | null; remitente?: string }>; // `${msg}|${adj}`
  persistidos: Map<string, string[]>; // hash → comprobante ids (flito_soportes)
  exitos: { id: string; lastPollAt: Date | null }[];
  pausas: { id: string; codigo: string }[];
  rotados: unknown[];
}
let st: Estado;
let nComp = 0;

function instalarRepo(): void {
  vi.spyOn(I.repoIngesta, 'conexionesDue').mockImplementation(async () => st.conexiones);
  vi.spyOn(I.repoIngesta, 'usuario').mockImplementation(async () => st.usuario);
  vi.spyOn(I.repoIngesta, 'patrones').mockImplementation(async () => st.patrones);
  vi.spyOn(I.repoIngesta, 'adjuntosProcesados').mockImplementation(async (_c, m) =>
    new Set([...st.procesados.keys()].filter((k) => k.startsWith(`${m}|`)).map((k) => k.split('|')[1]!)));
  vi.spyOn(I.repoIngesta, 'marcarProcesado').mockImplementation(async (_c, m, a, hash, loteId, ids) => {
    const k = `${m}|${a}`;
    if (!st.procesados.has(k)) st.procesados.set(k, { hash, loteId, ids, resultado: 'cargado', motivo: null });
  });
  vi.spyOn(I.repoIngesta, 'marcarRechazado').mockImplementation(async (_c, m, a, hash, loteId, motivo, meta) => {
    const k = `${m}|${a}`;
    if (!st.procesados.has(k)) st.procesados.set(k, { hash, loteId, ids: null, resultado: 'rechazado', motivo, remitente: meta?.remitente });
  });
  vi.spyOn(I.repoIngesta, 'persistidosPorHash').mockImplementation(async (hashes) =>
    new Map(hashes.filter((h) => st.persistidos.has(h)).map((h) => [h, st.persistidos.get(h)!])));
  vi.spyOn(I.repoIngesta, 'marcarExito').mockImplementation(async (c, lastPollAt) => { st.exitos.push({ id: c.id, lastPollAt }); });
  vi.spyOn(I.repoIngesta, 'pausar').mockImplementation(async (c, codigo) => { st.pausas.push({ id: c.id, codigo }); });
  vi.spyOn(I.repoIngesta, 'guardarRefreshRotado').mockImplementation(async (_c, p) => { st.rotados.push(p); return true; });
}

/** `cargarLote` falso: persiste cada archivo (hash → comprobantes) salvo los que `fallar` rechace; el resto, a su estilo. */
function cargarFalso(opts: { lanzarEn?: number; noGuardar?: (i: number) => boolean; rechazar?: (a: { buffer: Buffer }) => string | null } = {}): void {
  carga.cargarLote.mockImplementation(async (archivos: { originalname: string; buffer: Buffer }[]) => {
    const res = { aplicados: [], pendientes: [], duplicados: [], fallidos: [] as { archivo?: string; detalle: string }[], documentos: 0 };
    for (const [i, a] of archivos.entries()) {
      if (opts.lanzarEn === i) throw new Error('boom: contenido reservado');
      if (opts.noGuardar?.(i)) { res.fallidos.push({ archivo: a.originalname, detalle: 'No se pudo guardar el archivo' }); continue; }
      const rechazo = opts.rechazar?.(a);
      if (rechazo) { res.fallidos.push({ archivo: a.originalname, detalle: rechazo }); continue; }
      st.persistidos.set(sha(a.buffer), [`c-${++nComp}`]);
      res.documentos++;
    }
    return res;
  });
}

const conexion = (over: Partial<ConexionDue> = {}): ConexionDue => ({
  id: 'conn-1', usuarioId: USER, intervaloMinutos: 15, historicoDesde: new Date('2026-12-10T15:00:00.000Z'), lastPollAt: null,
  paquete: cifrarRefreshToken(REFRESH, USER), ...over,
});

const adj = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, nombre: `${id}.pdf`, contentType: 'application/pdf', size: 100, tipo: '#microsoft.graph.fileAttachment', ...extra });
const mensaje = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, remitente: REMITENTE, asunto: ASUNTO, recibidoEn: '2026-12-17T14:30:00.000Z', tieneAdjuntos: true, ...over });

/** Un mensaje con sus adjuntos y los bytes que Graph devuelve por id de adjunto. */
function graphCon(mensajes: ReturnType<typeof mensaje>[], porMensaje: Record<string, ReturnType<typeof adj>[]>, bytes: Record<string, Buffer | null>, truncado = false): void {
  g.mensajes.mockResolvedValue({ mensajes, truncado });
  g.adjuntos.mockImplementation(async (_t: string, m: string) => porMensaje[m] ?? []);
  g.descargar.mockImplementation(async (_t: string, _m: string, a: string) => bytes[a] ?? null);
}

beforeEach(() => {
  vi.restoreAllMocks();
  lineas.length = 0; nComp = 0;
  cfg.configurada = true;
  (env as unknown as Record<string, string>).OUTLOOK_ENC_KEY = '9e2b4d6f8a0c1e3a5b7d9f1c3e5a7b9d0f2c4e6a8b1d3f5c7e9a0b2d4f6c8e1a';
  g.refrescar.mockReset(); g.mensajes.mockReset(); g.adjuntos.mockReset(); g.descargar.mockReset(); carga.cargarLote.mockReset();
  g.refrescar.mockResolvedValue({ accessToken: TOKEN_ACCESO, refreshTokenNuevo: null });
  st = {
    conexiones: [], usuario: { id: USER, username: 'ana', role: 'financiera', activo: true }, patrones: [REMITENTE],
    procesados: new Map(), persistidos: new Map(), exitos: [], pausas: [], rotados: [],
  };
  instalarRepo();
  cargarFalso();
});

describe('remitentePermitido (RN-OUT-8)', () => {
  it('I-M1 · correo exacto, @dominio, mayúsculas; @dominio no es subcadena; sin remitente no entra', () => {
    expect(I.remitentePermitido('ana@proveedor.com', ['ana@proveedor.com'])).toBe(true);
    expect(I.remitentePermitido('Ana@Proveedor.COM', ['ana@proveedor.com'])).toBe(true);
    expect(I.remitentePermitido('otra@proveedor.com', ['ana@proveedor.com'])).toBe(false);
    expect(I.remitentePermitido('x@proveedor.com', ['@proveedor.com'])).toBe(true);
    expect(I.remitentePermitido('x@PROVEEDOR.com', ['@proveedor.com'])).toBe(true);
    expect(I.remitentePermitido('x@sub.proveedor.com', ['@proveedor.com'])).toBe(false);
    expect(I.remitentePermitido('x@noproveedor.com', ['@proveedor.com'])).toBe(false);
    expect(I.remitentePermitido('x@proveedor.com.evil.com', ['@proveedor.com'])).toBe(false);
    expect(I.remitentePermitido(null, ['@proveedor.com'])).toBe(false);
  });

  it('lista VACÍA = todos los remitentes (decisión 2026-12-21), pero nunca un mensaje sin remitente', () => {
    expect(I.remitentePermitido('ana@proveedor.com', [])).toBe(true);
    expect(I.remitentePermitido('cualquiera@otro.com', [])).toBe(true);
    expect(I.remitentePermitido(null, [])).toBe(false);
    expect(I.remitentePermitido('', [])).toBe(false);
  });
  it('nombreSeguro: sin rutas ni caracteres raros, siempre .pdf', () => {
    expect(I.nombreSeguro('../../etc/passwd', 0)).toBe('.._.._etc_passwd.pdf');
    expect(I.nombreSeguro('Factura 12.PDF', 0)).toBe('Factura 12.PDF');
    expect(I.nombreSeguro('a<b>.pdf', 0)).toBe('a_b_.pdf');
    expect(I.nombreSeguro('.pdf', 2)).toBe('adjunto-3.pdf');
    expect(I.nombreSeguro('x'.repeat(300) + '.pdf', 0)).toHaveLength(120);
  });
});

describe('filtro de remitentes y PDF-only', () => {
  it('I-M1 · remitente no permitido: no se piden sus adjuntos ni se llama a cargarLote; la conexión termina OK', async () => {
    graphCon([mensaje('m1', { remitente: 'spam@otro.com' })], { m1: [adj('a1')] }, { a1: pdf('x') });
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'ok', mensajes: 1, adjuntos: 0 });
    expect(g.adjuntos).not.toHaveBeenCalled();
    expect(carga.cargarLote).not.toHaveBeenCalled();
    expect(st.exitos).toEqual([{ id: 'conn-1', lastPollAt: INICIO }]);
  });

  it('lista VACÍA + remitente cualquiera: se lee Graph, el PDF llega a cargarLote y last_poll_at avanza', async () => {
    st.patrones = [];
    graphCon([mensaje('m1', { remitente: 'quien-sea@desconocido.org' })], { m1: [adj('a1')] }, { a1: pdf('todos') });
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'ok', mensajes: 1, adjuntos: 1 });
    expect(g.mensajes).toHaveBeenCalledTimes(1);
    expect(carga.cargarLote).toHaveBeenCalledTimes(1);
    expect(carga.cargarLote.mock.calls[0]![3]).toMatchObject({ origenCarga: 'correo', correoRemitente: 'quien-sea@desconocido.org' });
    expect(st.exitos).toEqual([{ id: 'conn-1', lastPollAt: INICIO }]);
  });

  it('lista VACÍA + mensaje SIN remitente: no se piden sus adjuntos ni se entrega; la conexión termina OK y avanza', async () => {
    st.patrones = [];
    graphCon([mensaje('m1', { remitente: null })], { m1: [adj('a1')] }, { a1: pdf('anonimo') });
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'ok', mensajes: 1, adjuntos: 0 });
    expect(g.adjuntos).not.toHaveBeenCalled();
    expect(carga.cargarLote).not.toHaveBeenCalled();
    expect(st.exitos).toEqual([{ id: 'conn-1', lastPollAt: INICIO }]);
  });

  it('lista NO vacía + remitente fuera de la lista: no se entrega (regresión de RN-OUT-8)', async () => {
    st.patrones = ['@proveedor.com', 'ana@empresa.com'];
    graphCon([mensaje('m1', { remitente: 'otro@noproveedor.com' })], { m1: [adj('a1')] }, { a1: pdf('fuera') });
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'ok', mensajes: 1, adjuntos: 0 });
    expect(g.adjuntos).not.toHaveBeenCalled();
    expect(carga.cargarLote).not.toHaveBeenCalled();
  });

  it('correo exacto en mayúsculas y @dominio entregan el PDF a cargarLote con el meta de origen', async () => {
    st.patrones = ['@proveedor.com'];
    graphCon([mensaje('m1', { remitente: 'compras@proveedor.com' })], { m1: [adj('a1')] }, { a1: pdf('uno') });
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'ok', adjuntos: 1 });
    const [archivos, loteId, ctx, meta] = carga.cargarLote.mock.calls[0]!;
    expect(archivos).toHaveLength(1);
    expect(archivos[0]).toMatchObject({ originalname: 'a1.pdf', mimetype: 'application/pdf' });
    expect(loteId).toMatch(/^[0-9a-f-]{36}$/);
    expect(ctx).toEqual({ userId: USER, username: 'ana', role: 'financiera' });
    expect(meta).toEqual({ origenCarga: 'correo', correoRemitente: 'compras@proveedor.com', correoAsunto: ASUNTO });
  });

  it('PDF-only: sin adjuntos, imagen, itemAttachment, sobrepeso y cabecera falsa NO llegan a cargarLote; solo el PDF real', async () => {
    graphCon(
      [mensaje('m0', { tieneAdjuntos: false }), mensaje('m1')],
      { m1: [
        adj('img', { nombre: 'foto.jpg', contentType: 'image/jpeg' }),
        adj('item', { tipo: '#microsoft.graph.itemAttachment' }),
        adj('gordo', { size: MAX_BYTES_ADJUNTO + 1 }),
        adj('falso'),
        adj('bueno'),
      ] },
      { falso: Buffer.from('<html>no soy pdf</html>'), bueno: pdf('real'), img: pdf('x'), item: pdf('y'), gordo: pdf('z') },
    );
    const r = await ing(conexion(), INICIO);
    expect(r.adjuntos).toBe(1);
    expect(g.adjuntos).toHaveBeenCalledTimes(1); // m0 no tiene adjuntos: ni se consulta
    expect(g.descargar.mock.calls.map((c) => c[2])).toEqual(['falso', 'bueno']); // img/item/gordo ni se descargan
    expect(carga.cargarLote.mock.calls[0]![0]).toHaveLength(1);
    // La cabecera falsa NO llega a cargarLote pero queda marcada `rechazado` (0392): no se descarga en cada latido.
    expect([...st.procesados.keys()]).toEqual(['m1|falso', 'm1|bueno']);
    expect(st.procesados.get('m1|falso')).toMatchObject({ resultado: 'rechazado', motivo: I.MOTIVO_NO_ES_PDF, ids: null });
    expect(r.rechazados).toBe(1);
  });

  it('mensaje con solo adjuntos no PDF: cero llamadas a cargarLote', async () => {
    graphCon([mensaje('m1')], { m1: [adj('img', { nombre: 'foto.png', contentType: 'image/png' })] }, {});
    expect((await ing(conexion(), INICIO)).adjuntos).toBe(0);
    expect(carga.cargarLote).not.toHaveBeenCalled();
  });
});

describe('idempotencia (RN-OUT-9) y lotes (RN-OUT-10)', () => {
  it('reprocesar el mismo mensaje/adjunto no descarga ni entrega de nuevo', async () => {
    graphCon([mensaje('m1')], { m1: [adj('a1')] }, { a1: pdf('uno') });
    await ing(conexion(), INICIO);
    await ing(conexion(), INICIO);
    expect(carga.cargarLote).toHaveBeenCalledTimes(1);
    expect(g.descargar).toHaveBeenCalledTimes(1);
    expect(st.procesados.size).toBe(1);
    const m = st.procesados.get('m1|a1')!;
    expect(m.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(m.ids).toEqual(['c-1']);
  });

  it('I-M2 · fallo a mitad: cargarLote persiste el 1.º y lanza en el 2.º → solo el 1.º queda marcado, la conexión no avanza y se reintenta', async () => {
    cargarFalso({ lanzarEn: 1 });
    graphCon([mensaje('m1')], { m1: [adj('a1'), adj('a2')] }, { a1: pdf('uno'), a2: pdf('dos') });
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'transitorio' });
    expect([...st.procesados.keys()]).toEqual(['m1|a1']);
    expect(st.exitos).toEqual([]);
    expect(st.pausas).toEqual([]);
    // Reintento: cargarLote ya no falla; solo se descarga y entrega a2.
    cargarFalso();
    g.descargar.mockClear(); carga.cargarLote.mockClear();
    expect(await ing(conexion(), INICIO)).toMatchObject({ desenlace: 'ok', adjuntos: 1 });
    expect(g.descargar.mock.calls.map((c) => c[2])).toEqual(['a2']);
    expect([...st.procesados.keys()].sort()).toEqual(['m1|a1', 'm1|a2']);
  });

  it('un fallido NO_GUARDADO (S3/BD) no se marca y frena el avance; un duplicado de otra puerta sí queda marcado', async () => {
    cargarFalso({ noGuardar: (i) => i === 0 });
    graphCon([mensaje('m1')], { m1: [adj('a1'), adj('a2')] }, { a1: pdf('uno'), a2: pdf('dos') });
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'transitorio', codigo: 'no_guardado' });
    expect([...st.procesados.keys()]).toEqual(['m1|a2']);
    expect(st.exitos).toEqual([]);
    // Duplicado: el hash ya está vigente (lo cargó otra puerta) → cargarLote lo reporta duplicado y aquí queda marcado.
    st.procesados.clear();
    st.persistidos.set(sha(pdf('uno')), ['c-previo']);
    carga.cargarLote.mockImplementation(async () => ({ aplicados: [], pendientes: [], duplicados: [{}], fallidos: [], documentos: 0 }));
    graphCon([mensaje('m1')], { m1: [adj('a1')] }, { a1: pdf('uno') });
    expect(await ing(conexion(), INICIO)).toMatchObject({ desenlace: 'ok', adjuntos: 1 });
    expect(st.procesados.get('m1|a1')!.ids).toEqual(['c-previo']);
  });

  it('más de 5 PDF en un mensaje → varios lotes (5 + 2), cada uno con su loteId', async () => {
    const ids = Array.from({ length: 7 }, (_, i) => `a${i}`);
    graphCon([mensaje('m1')], { m1: ids.map((i) => adj(i)) }, Object.fromEntries(ids.map((i) => [i, pdf(i)])));
    const r = await ing(conexion(), INICIO);
    expect(r.adjuntos).toBe(7);
    expect(carga.cargarLote).toHaveBeenCalledTimes(2);
    expect(carga.cargarLote.mock.calls.map((c) => c[0].length)).toEqual([5, 2]);
    expect(carga.cargarLote.mock.calls[0]![1]).not.toBe(carga.cargarLote.mock.calls[1]![1]);
    expect(st.procesados.size).toBe(7);
  });
});

describe('rechazos definitivos por el documento (RN-OUT-9, 0392)', () => {
  const esDanado = (a: { buffer: Buffer }) => (a.buffer.toString('latin1').includes('cifrado') ? DANADO : null);

  it('I-M6 · DANADO → `rechazado` con su motivo y sin PII; el siguiente latido no lo descarga ni lo entrega otra vez', async () => {
    cargarFalso({ rechazar: esDanado });
    graphCon([mensaje('m1')], { m1: [adj('soat')] }, { soat: pdf('cifrado') });
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'ok', adjuntos: 0, rechazados: 1 });
    expect(st.procesados.get('m1|soat')).toEqual({
      hash: sha(pdf('cifrado')), loteId: expect.stringMatching(/^[0-9a-f-]{36}$/), ids: null, resultado: 'rechazado', motivo: DANADO,
      remitente: REMITENTE,
    });
    expect(st.exitos).toHaveLength(1); // el rechazo no frena el avance
    g.descargar.mockClear(); carga.cargarLote.mockClear();
    expect(await ing(conexion(), INICIO)).toMatchObject({ desenlace: 'ok', adjuntos: 0, rechazados: 0 });
    expect(g.descargar).not.toHaveBeenCalled();
    expect(carga.cargarLote).not.toHaveBeenCalled();
  });

  it.each([
    ['NO_ADMITIDO', 'No es PDF ni imagen admitida'], ['DEMASIADAS_PAGINAS', 'PDF de más de 150 páginas: pártelo'], ['PESO', 'Pesa más de 15 MB'],
  ])('%s también es definitivo', async (_k, detalle) => {
    cargarFalso({ rechazar: () => detalle });
    graphCon([mensaje('m1')], { m1: [adj('a1')] }, { a1: pdf('uno') });
    expect(await ing(conexion(), INICIO)).toMatchObject({ desenlace: 'ok', rechazados: 1 });
    expect(st.procesados.get('m1|a1')).toMatchObject({ resultado: 'rechazado', motivo: detalle });
  });

  it('correo mixto: 1 cargado + 1 rechazado en el mismo envío → cada uno con su resultado', async () => {
    cargarFalso({ rechazar: esDanado });
    graphCon([mensaje('m1')], { m1: [adj('bueno'), adj('malo')] }, { bueno: pdf('real'), malo: pdf('cifrado') });
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'ok', adjuntos: 1, rechazados: 1 });
    expect(st.procesados.get('m1|bueno')).toMatchObject({ resultado: 'cargado', motivo: null, ids: ['c-1'] });
    expect(st.procesados.get('m1|malo')).toMatchObject({ resultado: 'rechazado', motivo: DANADO, ids: null });
  });

  it('dos adjuntos con el MISMO nombre: cada fallido se asocia a su adjunto (nombres únicos en el envío)', async () => {
    cargarFalso({ rechazar: esDanado });
    graphCon([mensaje('m1')], { m1: [adj('a1', { nombre: 'SOAT.pdf' }), adj('a2', { nombre: 'soat.pdf' })] }, { a1: pdf('real'), a2: pdf('cifrado') });
    await ing(conexion(), INICIO);
    expect(carga.cargarLote.mock.calls[0]![0].map((a: { originalname: string }) => a.originalname)).toEqual(['SOAT.pdf', 'soat (2).pdf']);
    expect(st.procesados.get('m1|a1')).toMatchObject({ resultado: 'cargado' });
    expect(st.procesados.get('m1|a2')).toMatchObject({ resultado: 'rechazado', motivo: DANADO });
  });

  it('un fallido del documento que no se puede asociar a un adjunto no se marca (se reintenta)', async () => {
    carga.cargarLote.mockImplementation(async () => ({
      aplicados: [], pendientes: [], duplicados: [], fallidos: [{ archivo: 'otro.pdf', detalle: DANADO }], documentos: 0,
    }));
    graphCon([mensaje('m1')], { m1: [adj('a1')] }, { a1: pdf('uno') });
    expect(await ing(conexion(), INICIO)).toMatchObject({ desenlace: 'ok', rechazados: 0 });
    expect(st.procesados.size).toBe(0);
  });

  it('bytes sin `%PDF-` → `rechazado` «No es un PDF válido»; bytes sobre el tope → «Pesa más de 15 MB»; ninguno llega a cargarLote', async () => {
    const gordo = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(MAX_BYTES_ADJUNTO)]);
    graphCon([mensaje('m1')], { m1: [adj('html'), adj('gordo')] }, { html: Buffer.from('<html>hola</html>'), gordo });
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'ok', adjuntos: 0, rechazados: 2 });
    expect(carga.cargarLote).not.toHaveBeenCalled();
    expect(st.procesados.get('m1|html')).toMatchObject({ resultado: 'rechazado', motivo: 'No es un PDF válido', loteId: null, hash: sha(Buffer.from('<html>hola</html>')) });
    expect(st.procesados.get('m1|gordo')).toMatchObject({ resultado: 'rechazado', motivo: 'Pesa más de 15 MB', loteId: null });
  });

  it('regresión: NO_GUARDADO junto a un DANADO → el DANADO queda rechazado, el NO_GUARDADO NO se marca y la conexión no avanza', async () => {
    cargarFalso({ noGuardar: (i) => i === 0, rechazar: esDanado });
    graphCon([mensaje('m1')], { m1: [adj('a1'), adj('a2')] }, { a1: pdf('uno'), a2: pdf('cifrado') });
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'transitorio', codigo: 'no_guardado' });
    expect([...st.procesados.keys()]).toEqual(['m1|a2']);
    expect(st.procesados.get('m1|a2')).toMatchObject({ resultado: 'rechazado' });
    expect(st.exitos).toEqual([]);
    // Reintento: solo se descarga y entrega a1.
    cargarFalso({ rechazar: esDanado });
    g.descargar.mockClear(); carga.cargarLote.mockClear();
    expect(await ing(conexion(), INICIO)).toMatchObject({ desenlace: 'ok', adjuntos: 1 });
    expect(g.descargar.mock.calls.map((c) => c[2])).toEqual(['a1']);
  });

  it('nombresUnicos: sin distinguir mayúsculas, en orden y sin pasar de 120', () => {
    expect(I.nombresUnicos(['a.pdf', 'A.pdf', 'a.pdf', 'a (2).pdf'])).toEqual(['a.pdf', 'A (2).pdf', 'a (3).pdf', 'a (2) (2).pdf']);
    const largo = `${'x'.repeat(116)}.pdf`;
    const [, otro] = I.nombresUnicos([largo, largo]);
    expect(otro).toHaveLength(120);
    expect(otro).toMatch(/ \(2\)\.pdf$/);
  });
});

describe('ventana y watermark (RN-OUT-7/12)', () => {
  it('primera vez: desde historico_desde − 30 min; después: desde last_poll_at − 30 min; el éxito guarda el INICIO de la conexión', async () => {
    expect(I.COLCHON_SOLAPE_MS).toBe(30 * 60_000);
    graphCon([], {}, {});
    await ing(conexion(), INICIO);
    expect(g.mensajes.mock.calls[0]![1]).toEqual(new Date('2026-12-10T14:30:00.000Z'));
    expect(st.exitos).toEqual([{ id: 'conn-1', lastPollAt: INICIO }]);
    g.mensajes.mockClear(); st.exitos.length = 0;
    await ing(conexion({ lastPollAt: new Date('2026-12-17T14:00:00.000Z') }), INICIO);
    expect(g.mensajes.mock.calls[0]![1]).toEqual(new Date('2026-12-17T13:30:00.000Z'));
    expect(st.exitos[0]!.lastPollAt).toEqual(INICIO);
  });

  it('correo externo retenido por Microsoft (receivedDateTime 10 min ANTES de last_poll_at) entra en la ventana y se ingiere', async () => {
    const lastPollAt = new Date('2026-12-17T14:00:00.000Z');
    const recibidoEn = '2026-12-17T13:50:00.000Z'; // llegó al servidor a las 13:50, Safe Attachments lo entregó después de 14:00
    graphCon([mensaje('m1', { recibidoEn })], { m1: [adj('a1')] }, { a1: pdf('retenido') });
    const r = await ing(conexion({ lastPollAt }), INICIO);
    const desde = g.mensajes.mock.calls[0]![1] as Date;
    expect(desde.getTime()).toBeLessThanOrEqual(Date.parse(recibidoEn)); // con el colchón de 2 min (13:58) quedaba fuera
    expect(r).toMatchObject({ desenlace: 'ok', mensajes: 1, adjuntos: 1 });
    expect([...st.procesados.keys()]).toEqual(['m1|a1']);
  });

  it('lectura truncada por los topes: avanza a último tratado + colchón (topado en el inicio), nunca hacia atrás', async () => {
    graphCon([mensaje('m1', { recibidoEn: '2026-12-17T13:00:00.000Z' }), mensaje('m2', { recibidoEn: '2026-12-17T13:30:00.000Z' })], {}, {}, true);
    await ing(conexion({ lastPollAt: new Date('2026-12-17T12:00:00.000Z') }), INICIO);
    expect(st.exitos[0]!.lastPollAt).toEqual(new Date('2026-12-17T14:00:00.000Z')); // 13:30 + 30 min → próximo desde 13:30
    st.exitos.length = 0;
    // Tope en el inicio: 14:45 + 30 min pasaría de las 15:00.
    graphCon([mensaje('m1', { recibidoEn: '2026-12-17T14:45:00.000Z' })], {}, {}, true);
    await ing(conexion({ lastPollAt: new Date('2026-12-17T14:00:00.000Z') }), INICIO);
    expect(st.exitos[0]!.lastPollAt).toEqual(INICIO);
    st.exitos.length = 0;
    // Nunca hacia atrás: todo lo tratado está en el borde del desde (13:30) → 13:30 + 30 min = last_poll_at → no se toca.
    graphCon([mensaje('m1', { recibidoEn: '2026-12-17T13:30:00.000Z' })], {}, {}, true);
    await ing(conexion({ lastPollAt: new Date('2026-12-17T14:00:00.000Z') }), INICIO);
    expect(st.exitos[0]!.lastPollAt).toBeNull();
    st.exitos.length = 0;
    // Sin nada tratado (cortado antes del primer mensaje): no avanza.
    graphCon([], {}, {}, true);
    await ing(conexion({ lastPollAt: new Date('2026-12-17T14:00:00.000Z') }), INICIO);
    expect(st.exitos[0]!.lastPollAt).toBeNull();
  });

  it('lectura truncada dentro del solape (más mensajes que los topes en 30 min): avanza y no se atasca releyendo el mismo tramo', async () => {
    const lastPollAt = new Date('2026-12-17T14:00:00.000Z');
    graphCon([mensaje('m1', { recibidoEn: '2026-12-17T13:35:00.000Z' }), mensaje('m2', { recibidoEn: '2026-12-17T13:45:00.000Z' })], {}, {}, true);
    await ing(conexion({ lastPollAt }), INICIO);
    const desdeAntes = g.mensajes.mock.calls[0]![1] as Date;
    expect(desdeAntes).toEqual(new Date('2026-12-17T13:30:00.000Z'));
    const avance = st.exitos[0]!.lastPollAt!;
    expect(avance).toEqual(new Date('2026-12-17T14:15:00.000Z')); // la regla anterior (13:45 < 14:00 → null) lo dejaba atascado
    // Siguiente latido: arranca en lo último tratado (no se salta nada posterior) y estrictamente después del desde anterior.
    g.mensajes.mockClear(); st.exitos.length = 0;
    graphCon([], {}, {});
    await ing(conexion({ lastPollAt: avance }), INICIO);
    const desdeDespues = g.mensajes.mock.calls[0]![1] as Date;
    expect(desdeDespues).toEqual(new Date('2026-12-17T13:45:00.000Z'));
    expect(desdeDespues.getTime()).toBeGreaterThan(desdeAntes.getTime());
  });
});

describe('errores de Graph/Entra', () => {
  it('I-M4 · AUTH_REVOCADA (invalid_grant) pausa la conexión con el código corto; no se reintenta en el mismo latido', async () => {
    g.refrescar.mockRejectedValue(new GraphIngestaError('AUTH_REVOCADA', 'invalid_grant'));
    const r = await ing(conexion(), INICIO);
    expect(r).toMatchObject({ desenlace: 'pausada', codigo: 'invalid_grant' });
    expect(st.pausas).toEqual([{ id: 'conn-1', codigo: 'invalid_grant' }]);
    expect(st.exitos).toEqual([]);
    expect(g.refrescar).toHaveBeenCalledTimes(1);
  });

  it('401 de Graph al listar → pausa con auth_revocada', async () => {
    g.mensajes.mockRejectedValue(new GraphIngestaError('AUTH_REVOCADA', 'auth_revocada'));
    expect((await ing(conexion(), INICIO)).desenlace).toBe('pausada');
    expect(st.pausas).toEqual([{ id: 'conn-1', codigo: 'auth_revocada' }]);
  });

  it('I-M3 · TRANSITORIO (429/5xx/red) no pausa ni avanza last_poll_at ni toca el estado', async () => {
    for (const codigo of ['http_429', 'http_503', 'red', 'timeout']) {
      g.mensajes.mockRejectedValueOnce(new GraphIngestaError('TRANSITORIO', codigo, 30_000));
      const r = await ing(conexion(), INICIO);
      expect(r).toMatchObject({ desenlace: 'transitorio', codigo });
    }
    expect(st.pausas).toEqual([]);
    expect(st.exitos).toEqual([]);
  });

  it('usuario inactivo o borrado → pausa con usuario_inactivo SIN llamar a Graph', async () => {
    st.usuario = { id: USER, username: 'ana', role: 'financiera', activo: false };
    expect(await ing(conexion(), INICIO)).toMatchObject({ desenlace: 'pausada', codigo: 'usuario_inactivo' });
    st.usuario = null;
    expect((await ing(conexion(), INICIO)).desenlace).toBe('pausada');
    expect(st.pausas.map((p) => p.codigo)).toEqual(['usuario_inactivo', 'usuario_inactivo']);
    expect(g.refrescar).not.toHaveBeenCalled();
    expect(g.mensajes).not.toHaveBeenCalled();
  });

  it('un error interno (cifrado ilegible, BD) deja la conexión como está', async () => {
    const r = await ing(conexion({ usuarioId: 999 }), INICIO); // el AAD no corresponde: no descifra
    expect(r).toMatchObject({ desenlace: 'transitorio', codigo: 'interno' });
    expect(st.pausas).toEqual([]);
    expect(st.exitos).toEqual([]);
  });
});

describe('rotación del refresh token (RN-OUT-13)', () => {
  it('I-M5 · si Entra rota el token se re-cifra con un aad_nonce NUEVO y el viejo no sirve', async () => {
    g.refrescar.mockResolvedValue({ accessToken: TOKEN_ACCESO, refreshTokenNuevo: 'RT-ROTADO-789' });
    graphCon([], {}, {});
    const c = conexion();
    const viejo = c.paquete!;
    await ing(c, INICIO);
    expect(g.refrescar).toHaveBeenCalledWith(REFRESH);
    expect(st.rotados).toHaveLength(1);
    const nuevo = st.rotados[0] as typeof viejo;
    expect(nuevo.aadNonce).not.toBe(viejo.aadNonce);
    expect(descifrarRefreshToken(nuevo, USER)).toBe('RT-ROTADO-789');
    expect(() => descifrarRefreshToken({ ...nuevo, aadNonce: viejo.aadNonce }, USER)).toThrow();
    expect(st.exitos).toHaveLength(1); // la lectura siguió y terminó bien
  });

  it('sin rotación no se escribe el paquete', async () => {
    graphCon([], {}, {});
    await ing(conexion(), INICIO);
    expect(st.rotados).toEqual([]);
  });
});

describe('el latido sobre varias conexiones', () => {
  it('una conexión que falla no frena a las demás; el resumen cuenta cada desenlace', async () => {
    st.conexiones = [conexion({ id: 'c-a' }), conexion({ id: 'c-b' }), conexion({ id: 'c-c' })];
    g.mensajes
      .mockRejectedValueOnce(new GraphIngestaError('TRANSITORIO', 'http_500'))
      .mockRejectedValueOnce(new GraphIngestaError('AUTH_REVOCADA', 'invalid_grant'))
      .mockResolvedValueOnce({ mensajes: [], truncado: false });
    const r = await I.ingerirConexionesDue(new Date());
    expect(r).toEqual({ conexiones: 3, ok: 1, pausadas: 1, transitorias: 1, mensajes: 0, adjuntos: 0 });
    expect(st.exitos.map((e) => e.id)).toEqual(['c-c']);
    expect(st.pausas.map((p) => p.id)).toEqual(['c-b']);
  });

  it('sin configuración del ambiente (app de Entra o llave) no se toca ninguna conexión', async () => {
    cfg.configurada = false;
    st.conexiones = [conexion()];
    expect(await I.ingerirConexionesDue(new Date())).toBeNull();
    expect(I.repoIngesta.conexionesDue).not.toHaveBeenCalled();
    expect(g.refrescar).not.toHaveBeenCalled();
  });
});

describe('Ley 1581: los logs no llevan tokens, asuntos ni remitentes', () => {
  it('ningún log de un recorrido con éxito, un transitorio, una pausa y un fallo de cargarLote contiene secretos ni PII', async () => {
    g.refrescar.mockResolvedValue({ accessToken: TOKEN_ACCESO, refreshTokenNuevo: 'RT-ROTADO-789' });
    cargarFalso({ lanzarEn: 0 });
    graphCon([mensaje('m1')], { m1: [adj('a1')] }, { a1: pdf('uno') });
    await ing(conexion(), INICIO); // carga lanza con un mensaje que trae «contenido reservado»
    g.mensajes.mockRejectedValueOnce(new GraphIngestaError('TRANSITORIO', 'http_503'));
    await ing(conexion(), INICIO);
    g.mensajes.mockRejectedValueOnce(new GraphIngestaError('AUTH_REVOCADA', 'invalid_grant'));
    await ing(conexion(), INICIO);
    st.usuario = null;
    await ing(conexion(), INICIO);
    const todo = JSON.stringify(lineas);
    expect(lineas.length).toBeGreaterThan(0);
    for (const prohibido of [TOKEN_ACCESO, REFRESH, 'RT-ROTADO-789', ASUNTO, 'ASUNTO-RESERVADO', REMITENTE, 'proveedor.com', 'contenido reservado']) {
      expect(todo).not.toContain(prohibido);
    }
  });
});
