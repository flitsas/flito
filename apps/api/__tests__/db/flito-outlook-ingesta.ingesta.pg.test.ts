// Épica #15147 (ADR-0066, PR 2) — las consultas REALES del motor de ingesta contra PostgreSQL, dentro de una transacción que SIEMPRE
// se deshace (se SALTA sin TEST_DATABASE_URL; requiere las migraciones 0377 y 0378 aplicadas). Fija:
//   (a) qué conexiones «tocan»: activa y sin lectura o con el intervalo vencido; una pausada NUNCA (no se reintenta hasta reconectar);
//   (b) la idempotencia real: el UNIQUE (conexión, mensaje, adjunto) + ON CONFLICT DO NOTHING no duplica;
//   (c) `persistidosPorHash`: qué hash quedó persistido y con qué comprobantes;
//   (d) las escrituras de resultado atadas al `aad_nonce` (un reconectar a mitad de lectura no se pisa);
//   (e) 0392: el rechazo por el documento se registra (`resultado`/`motivo` con sus CHECK) y el historial lo agrupa por correo.
// Datos sintéticos; Graph, Entra y el almacenamiento no intervienen.
import { describe, expect, it, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import * as schema from '../../src/db/schema.js';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';

const h = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('../../src/db/client.js', () => ({
  db: new Proxy({}, { get: (_t, p) => { const d = h.db as Record<string | symbol, unknown>; const v = d[p]; return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(d) : v; } }),
  getPoolStats: () => ({}),
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.carga.js', () => ({
  cargarLote: vi.fn(),
  DETALLE_FALLIDO: {
    NO_ADMITIDO: 'No es PDF ni imagen admitida', DEMASIADAS_PAGINAS: 'PDF de más de 150 páginas: pártelo',
    DANADO: 'El archivo está dañado o cifrado', PESO: 'Pesa más de 15 MB', NO_GUARDADO: 'No se pudo guardar el archivo',
  },
}));
const pii = vi.hoisted(() => vi.fn());
vi.mock('../../src/shared/pii-audit.js', () => ({ logPiiAccess: pii }));

const { repoIngesta } = await import('../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.ingesta.js');
const { listarHistorialPropio } = await import('../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.service.js');

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);

async function conMundo(fn: (tx: postgres.TransactionSql) => Promise<void>): Promise<void> {
  const sql = abrirBase();
  try {
    await enTx(sql, async (tx) => {
      h.db = drizzle(Object.assign(tx, { options: sql.options }) as unknown as postgres.Sql, { schema });
      await fn(tx);
    });
  } finally {
    await sql.end({ timeout: 1 });
  }
}

let n = 0;
async function usuario(tx: postgres.TransactionSql, activo = true): Promise<number> {
  const [u] = await tx`INSERT INTO users (username, name, password_hash, role, active)
    VALUES (${`e15147-i-${Date.now()}-${++n}`}, 'Usuario Ingesta', 'x', 'admin', ${activo}) RETURNING id`;
  return u!.id as number;
}

interface Fila { id: string; aad: string }
async function conexion(tx: postgres.TransactionSql, userId: number, o: { estado?: string; pollHaceMin?: number | null; intervalo?: number } = {}): Promise<Fila> {
  const estado = o.estado ?? 'activa';
  const poll = o.pollHaceMin === undefined || o.pollHaceMin === null ? null : new Date(Date.now() - o.pollHaceMin * 60_000).toISOString();
  const conPaquete = estado !== 'desconectada';
  const [f] = await tx`INSERT INTO flito_outlook_conexiones
      (usuario_id, estado, mailbox_upn, refresh_cipher, refresh_iv, refresh_tag, refresh_key_version, aad_nonce, intervalo_minutos, last_poll_at, historico_desde)
    VALUES (${userId}, ${estado}, 'buzon@prueba.test',
      ${conPaquete ? Buffer.from('cipher') : null}, ${conPaquete ? Buffer.from('iv') : null}, ${conPaquete ? Buffer.from('tag') : null},
      ${conPaquete ? 1 : null}, ${conPaquete ? tx`gen_random_uuid()` : null}, ${o.intervalo ?? 15}, ${poll}::timestamptz, now() - interval '7 days')
    RETURNING id, aad_nonce`;
  return { id: f!.id as string, aad: f!.aad_nonce as string };
}

const due = async (ids: string[]): Promise<string[]> => (await repoIngesta.conexionesDue()).map((c) => c.id).filter((i) => ids.includes(i));
const dePaquete = (f: Fila) => ({ id: f.id, paquete: { aadNonce: f.aad } }) as unknown as Parameters<typeof repoIngesta.marcarExito>[0];

describe.skipIf(!URL_BASE)('ingesta de Outlook: consultas reales (RN-OUT-7/9/12)', () => {
  it('conexionesDue: sin lectura o con intervalo vencido, las más atrasadas primero; no tocan las recientes ni las pausadas (I-M4)', async () => {
    await conMundo(async (tx) => {
      const nueva = await conexion(tx, await usuario(tx), { pollHaceMin: null });
      const vencida = await conexion(tx, await usuario(tx), { pollHaceMin: 30, intervalo: 15 });
      const muyVencida = await conexion(tx, await usuario(tx), { pollHaceMin: 600, intervalo: 15 });
      const reciente = await conexion(tx, await usuario(tx), { pollHaceMin: 1, intervalo: 15 });
      const pausada = await conexion(tx, await usuario(tx), { estado: 'pausada_auth', pollHaceMin: null });
      const desconectada = await conexion(tx, await usuario(tx), { estado: 'desconectada' });
      const ids = [nueva, vencida, muyVencida, reciente, pausada, desconectada].map((f) => f.id);
      expect(await due(ids)).toEqual([nueva.id, muyVencida.id, vencida.id]);
      const filas = await repoIngesta.conexionesDue();
      const c = filas.find((x) => x.id === vencida.id)!;
      expect(c.paquete).toMatchObject({ keyVersion: 1, aadNonce: vencida.aad });
      expect(c.paquete!.cipher.toString()).toBe('cipher');
      expect(c.intervaloMinutos).toBe(15);
    });
  });

  it('marcarProcesado: el mismo (conexión, mensaje, adjunto) dos veces es UNA fila; otro adjunto del mismo mensaje es otra', async () => {
    await conMundo(async (tx) => {
      const c = await conexion(tx, await usuario(tx));
      const lote = '5e1f0c1a-0c6e-4d3a-9d0e-2b6f7a1c9e11';
      await repoIngesta.marcarProcesado(c.id, 'AAMk-1', 'att-1', HASH_A, lote, ['c1']);
      await repoIngesta.marcarProcesado(c.id, 'AAMk-1', 'att-1', HASH_B, lote, ['c-otro']); // reproceso: no pisa ni duplica
      await repoIngesta.marcarProcesado(c.id, 'AAMk-1', 'att-2', HASH_B, lote, []);
      const filas = await tx`SELECT attachment_id, content_hash, comprobante_ids FROM flito_outlook_mensajes_procesados WHERE conexion_id = ${c.id} ORDER BY attachment_id`;
      expect(filas.map((f) => [f.attachment_id, f.content_hash, f.comprobante_ids])).toEqual([['att-1', HASH_A, ['c1']], ['att-2', HASH_B, []]]);
      expect([...(await repoIngesta.adjuntosProcesados(c.id, 'AAMk-1'))].sort()).toEqual(['att-1', 'att-2']);
      expect((await repoIngesta.adjuntosProcesados(c.id, 'otro-mensaje')).size).toBe(0);
    });
  });

  it('persistidosPorHash: devuelve los comprobantes del soporte vigente de cada hash y omite los que no quedaron persistidos', async () => {
    await conMundo(async (tx) => {
      const uid = await usuario(tx);
      const [s] = await tx`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_id, subido_por_nombre)
        VALUES ('comprobante_pago', 'x.pdf', 'application/pdf', 'k/x.pdf', ${HASH_A}, 10, ${uid}, 'Usuario Ingesta') RETURNING id`;
      const [c] = await tx`INSERT INTO flito_comprobantes (lote_id, soporte_id, estado, motivo_pendiente, extraccion, origen_carga, correo_remitente, correo_asunto, subido_por_id, subido_por_nombre)
        VALUES (gen_random_uuid(), ${s!.id}, 'pendiente', 'ocr_no_disponible', '{}'::jsonb, 'correo', 'ana@prueba.test', 'Asunto', ${uid}, 'Usuario Ingesta') RETURNING id`;
      const mapa = await repoIngesta.persistidosPorHash([HASH_A, HASH_C]);
      expect(mapa.get(HASH_A)).toEqual([c!.id]);
      expect(mapa.has(HASH_C)).toBe(false);
      expect((await repoIngesta.persistidosPorHash([])).size).toBe(0);
    });
  });

  it('marcarExito: guarda last_poll_at, limpia el código de error y está atado al aad_nonce (un reconectar no se pisa)', async () => {
    await conMundo(async (tx) => {
      const c = await conexion(tx, await usuario(tx));
      await tx`UPDATE flito_outlook_conexiones SET last_error_code = 'http_503' WHERE id = ${c.id}`;
      const poll = new Date('2026-12-17T15:00:00.000Z');
      await repoIngesta.marcarExito({ id: c.id, paquete: { aadNonce: '11111111-1111-4111-8111-111111111111' } } as never, poll);
      let [f] = await tx`SELECT last_poll_at, last_error_code FROM flito_outlook_conexiones WHERE id = ${c.id}`;
      expect(f!.last_poll_at).toBeNull();
      expect(f!.last_error_code).toBe('http_503');
      await repoIngesta.marcarExito(dePaquete(c), poll);
      [f] = await tx`SELECT last_poll_at, last_error_code FROM flito_outlook_conexiones WHERE id = ${c.id}`;
      expect(new Date(f!.last_poll_at as string).toISOString()).toBe(poll.toISOString());
      expect(f!.last_error_code).toBeNull();
      // Sin avance (lectura cortada sin progreso): el código se limpia y last_poll_at no se mueve.
      await repoIngesta.marcarExito(dePaquete(c), null);
      [f] = await tx`SELECT last_poll_at FROM flito_outlook_conexiones WHERE id = ${c.id}`;
      expect(new Date(f!.last_poll_at as string).toISOString()).toBe(poll.toISOString());
    });
  });

  it('pausar: pasa a pausada_auth con el código y deja de ser elegible; con otro nonce (reconectó) no hace nada', async () => {
    await conMundo(async (tx) => {
      const c = await conexion(tx, await usuario(tx));
      await repoIngesta.pausar({ id: c.id, paquete: { aadNonce: '22222222-2222-4222-8222-222222222222' } } as never, 'invalid_grant');
      expect((await tx`SELECT estado FROM flito_outlook_conexiones WHERE id = ${c.id}`)[0]!.estado).toBe('activa');
      await repoIngesta.pausar(dePaquete(c), 'invalid_grant');
      const [f] = await tx`SELECT estado, last_error_code, last_poll_at FROM flito_outlook_conexiones WHERE id = ${c.id}`;
      expect(f).toMatchObject({ estado: 'pausada_auth', last_error_code: 'invalid_grant', last_poll_at: null });
      expect(await due([c.id])).toEqual([]);
    });
  });

  it('guardarRefreshRotado: reemplaza el paquete con el aad_nonce NUEVO solo si la conexión sigue siendo la misma', async () => {
    await conMundo(async (tx) => {
      const c = await conexion(tx, await usuario(tx));
      const nuevo = { cipher: Buffer.from('c2'), iv: Buffer.from('i2'), authTag: Buffer.from('t2'), keyVersion: 1, aadNonce: '33333333-3333-4333-8333-333333333333' };
      expect(await repoIngesta.guardarRefreshRotado({ id: c.id, paquete: { aadNonce: '44444444-4444-4444-8444-444444444444' } } as never, nuevo)).toBe(false);
      expect(await repoIngesta.guardarRefreshRotado(dePaquete(c), nuevo)).toBe(true);
      const [f] = await tx`SELECT refresh_cipher, aad_nonce FROM flito_outlook_conexiones WHERE id = ${c.id}`;
      expect((f!.refresh_cipher as Buffer).toString()).toBe('c2');
      expect(f!.aad_nonce).toBe(nuevo.aadNonce);
    });
  });

  it('usuario y patrones: un usuario inactivo o dado de baja no es «activo»; los patrones salen tal cual están guardados', async () => {
    await conMundo(async (tx) => {
      const activo = await usuario(tx);
      const inactivo = await usuario(tx, false);
      const borrado = await usuario(tx);
      await tx`UPDATE users SET deleted_at = now() WHERE id = ${borrado}`;
      expect((await repoIngesta.usuario(activo))!.activo).toBe(true);
      expect((await repoIngesta.usuario(inactivo))!.activo).toBe(false);
      expect((await repoIngesta.usuario(borrado))!.activo).toBe(false);
      expect(await repoIngesta.usuario(2_000_000_000)).toBeNull();
      const c = await conexion(tx, activo);
      await tx`INSERT INTO flito_outlook_remitentes (conexion_id, patron, creado_por_id) VALUES (${c.id}, 'ana@prueba.test', ${activo}), (${c.id}, '@prueba.test', ${activo})`;
      expect((await repoIngesta.patrones(c.id)).sort()).toEqual(['@prueba.test', 'ana@prueba.test']);
    });
  });

  it('marcarRechazado (0392): fila `rechazado` con motivo y sin comprobantes; no pisa un `cargado`; los CHECK exigen motivo solo si rechaza', async () => {
    await conMundo(async (tx) => {
      const c = await conexion(tx, await usuario(tx));
      const lote = '5e1f0c1a-0c6e-4d3a-9d0e-2b6f7a1c9e12';
      await repoIngesta.marcarProcesado(c.id, 'AAMk-1', 'att-1', HASH_A, lote, ['c1']);
      await repoIngesta.marcarRechazado(c.id, 'AAMk-1', 'att-1', HASH_A, lote, 'El archivo está dañado o cifrado'); // ya cargado: no pisa
      await repoIngesta.marcarRechazado(c.id, 'AAMk-1', 'att-2', HASH_B, null, 'No es un PDF válido', { remitente: 'ana@prueba.test', asunto: 'SOAT' });
      const filas = await tx`SELECT attachment_id, resultado, motivo, comprobante_ids, lote_id, correo_remitente
        FROM flito_outlook_mensajes_procesados WHERE conexion_id = ${c.id} ORDER BY attachment_id`;
      expect(filas.map((f) => [f.attachment_id, f.resultado, f.motivo, f.comprobante_ids, f.lote_id, f.correo_remitente])).toEqual([
        ['att-1', 'cargado', null, ['c1'], lote, null],
        ['att-2', 'rechazado', 'No es un PDF válido', null, null, 'ana@prueba.test'],
      ]);
      expect([...(await repoIngesta.adjuntosProcesados(c.id, 'AAMk-1'))].sort()).toEqual(['att-1', 'att-2']);
      await tx`SAVEPOINT ck`;
      await expect(tx`INSERT INTO flito_outlook_mensajes_procesados (conexion_id, graph_message_id, attachment_id, content_hash, resultado)
        VALUES (${c.id}, 'AAMk-2', 'att-1', ${HASH_C}, 'rechazado')`).rejects.toThrow(/ck_flito_outlook_mensajes_procesados_motivo/);
      await tx`ROLLBACK TO SAVEPOINT ck`;
      await expect(tx`INSERT INTO flito_outlook_mensajes_procesados (conexion_id, graph_message_id, attachment_id, content_hash, motivo)
        VALUES (${c.id}, 'AAMk-2', 'att-1', ${HASH_C}, 'x')`).rejects.toThrow(/ck_flito_outlook_mensajes_procesados_motivo/);
      await tx`ROLLBACK TO SAVEPOINT ck`;
      await expect(tx`INSERT INTO flito_outlook_mensajes_procesados (conexion_id, graph_message_id, attachment_id, content_hash, resultado)
        VALUES (${c.id}, 'AAMk-2', 'att-1', ${HASH_C}, 'otro')`).rejects.toThrow(/ck_flito_outlook_mensajes_procesados_resultado/);
      await tx`ROLLBACK TO SAVEPOINT ck`;
    });
  });

  it('historial (0392): por correo `cargado` / `rechazado` / `parcial`, `pdfs` = total y `motivos` distintos y ordenados', async () => {
    await conMundo(async (tx) => {
      const userId = await usuario(tx);
      const c = await conexion(tx, userId);
      const lote = '5e1f0c1a-0c6e-4d3a-9d0e-2b6f7a1c9e13';
      const meta = { remitente: 'ana@prueba.test', asunto: 'SOAT' };
      await repoIngesta.marcarProcesado(c.id, 'M-cargado', 'a1', HASH_A, lote, ['c1'], meta);
      await repoIngesta.marcarRechazado(c.id, 'M-rechazado', 'a1', HASH_B, lote, 'El archivo está dañado o cifrado', meta);
      await repoIngesta.marcarRechazado(c.id, 'M-rechazado', 'a2', HASH_C, null, 'No es un PDF válido', meta);
      await repoIngesta.marcarRechazado(c.id, 'M-rechazado', 'a3', HASH_C, null, 'No es un PDF válido', meta);
      await repoIngesta.marcarProcesado(c.id, 'M-parcial', 'a1', HASH_A, lote, ['c2'], meta);
      await repoIngesta.marcarRechazado(c.id, 'M-parcial', 'a2', HASH_B, lote, 'El archivo está dañado o cifrado', meta);
      const r = await listarHistorialPropio(userId, 25, 0, {} as never);
      expect(r.total).toBe(3);
      const por = Object.fromEntries(r.items.map((i) => [i.mensajeId, { pdfs: i.pdfs, resultado: i.resultado, motivos: i.motivos }]));
      expect(por).toEqual({
        'M-cargado': { pdfs: 1, resultado: 'cargado', motivos: [] },
        'M-rechazado': { pdfs: 3, resultado: 'rechazado', motivos: ['El archivo está dañado o cifrado', 'No es un PDF válido'] },
        'M-parcial': { pdfs: 2, resultado: 'parcial', motivos: ['El archivo está dañado o cifrado'] },
      });
      expect(pii).toHaveBeenCalled();
    });
  });
});
