process.env.TZ = 'UTC';
// Bug #15217 — las consultas completas del reintento, del listado y del script del acumulado contra PostgreSQL, con el esquema
// de la 0393, dentro de una transacción que termina en ROLLBACK. `aplicar` y la relectura (OCR) se mockean: abren su propia
// transacción o salen a la red. Se activa con TEST_DATABASE_URL.

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import type postgres from 'postgres';
import { leerMigracion, sembrarAdminActivo, URL_BASE } from '../helpers/base-en-tx.js';

const conexion = vi.hoisted(() => ({ sql: null as unknown as postgres.Sql }));
vi.mock('../../src/db/client.js', async () => {
  if (!process.env.TEST_DATABASE_URL) return { db: {}, getPoolStats: vi.fn() };
  const { default: pg } = await import('postgres');
  const { drizzle } = await import('drizzle-orm/postgres-js');
  // Una sola conexión: el BEGIN/ROLLBACK de cada caso envuelve todo lo que haga el servicio.
  conexion.sql = pg(process.env.TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
  const db = drizzle(conexion.sql);
  db.transaction = () => { throw new Error('una transacción propia confirmaría la del test'); };
  return { db, getPoolStats: vi.fn() };
});
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const aplicarMock = vi.fn();
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.aplicar.js', async (orig) => ({ ...await orig() as Record<string, unknown>, aplicar: aplicarMock }));
const leerDeNuevoMock = vi.fn();
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.relectura.js', async (orig) => ({ ...await orig() as Record<string, unknown>, leerDeNuevo: leerDeNuevoMock }));

const PLACA = 'XYZ987';
const ID_FLIT = 'FLIT-PRUEBA-15217';

describe.skipIf(!URL_BASE)('Bug #15217 — reintento, listado y script contra PostgreSQL', () => {
  let r: typeof import('../../src/modules/flito-comprobantes/flito-comprobantes.reintento.js');
  let servicio: typeof import('../../src/modules/flito-comprobantes/flito-comprobantes.service.js');
  let script: typeof import('../../src/scripts/flito-comprobantes-pendientes.js');
  let env: typeof import('../../src/config/env.js')['env'];
  let cruzarLectura: typeof import('../../src/modules/flito-comprobantes/flito-comprobantes.cruce.js')['cruzarLectura'];
  let usuario: number;
  let tramite: string;
  let n = 0;

  beforeAll(async () => {
    r = await import('../../src/modules/flito-comprobantes/flito-comprobantes.reintento.js');
    servicio = await import('../../src/modules/flito-comprobantes/flito-comprobantes.service.js');
    script = await import('../../src/scripts/flito-comprobantes-pendientes.js');
    ({ env } = await import('../../src/config/env.js'));
    ({ cruzarLectura } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.cruce.js'));
  });
  afterAll(async () => { await conexion.sql?.end(); });

  beforeEach(async () => {
    const { sql } = conexion;
    env.COMPROBANTES_AUTO_APLICAR = '1';
    env.COMPROBANTES_REINTENTO_CRON_ENABLED = true;
    aplicarMock.mockReset().mockImplementation(async (id: string) => {
      await sql`UPDATE flito_comprobantes SET estado = 'aplicado', motivo_pendiente = NULL, soporte_aplicado_id = soporte_id, es_pago = true, tramite_id = ${tramite},
        aplicado_automaticamente = true, aplicado_en = now() WHERE id = ${id}`;
    });
    leerDeNuevoMock.mockReset();
    await sql.unsafe('BEGIN');
    await sql.unsafe(`ALTER TABLE flito_comprobantes DROP COLUMN IF EXISTS evidencia, DROP COLUMN IF EXISTS auto_estado,
      DROP COLUMN IF EXISTS auto_evaluado_en, DROP COLUMN IF EXISTS auto_fallos, DROP COLUMN IF EXISTS auto_fallos_internos`);
    await sql.unsafe(leerMigracion('0393_flito_comprobantes_evidencia_reintento.sql'));
    // Fuera (solo en esta transacción) lo que ya hubiera pendiente en la base local: no es de la prueba.
    await sql`DELETE FROM flito_comprobantes`;
    usuario = await sembrarAdminActivo(sql);
    const [v] = await sql`INSERT INTO vehicles (plate, vin) VALUES (${PLACA}, 'VINSINTETICO15217') RETURNING id`;
    const [t] = await sql`INSERT INTO flito_tramites (id_flit, vehiculo_id, flit_estado, sincronizado_en)
      VALUES (${ID_FLIT}, ${v!.id as number}, 'Aprobado', now()) RETURNING id`;
    tramite = t!.id as string;
  });
  afterEach(async () => { await conexion.sql.unsafe('ROLLBACK'); });

  const campo = (valor: string | null) => ({ valor, confianza: valor === null ? 0 : 0.95, confiable: valor !== null });
  const lectura = (o: { placa?: string | null; idFlit?: string | null; vin?: string | null; concepto?: string }) => {
    const { placa = PLACA, idFlit = null, vin = null, concepto = 'derecho' } = o;
    return {
      extraccion: {
        tipoDocumento: campo('recibo_derecho'), esComprobantePago: campo('true'), concepto: campo(concepto), placa: campo(placa), vin: campo(vin),
        idFlit: campo(idFlit), valorTotal: campo('90000'), fechaPago: campo('2026-12-01'), numeroDocumento: campo('R-1'), emisor: campo('Transito'),
      },
      extraccionDestino: { placa: campo(PLACA), valorTotal: campo('90000') }, tipoDestino: 'recibo_derecho', claudeFallo: false,
      evidencia: { v: 1, placas: { claude: PLACA, local: PLACA, nombre: null }, claudeInconsistente: false, local: { estado: 'corrida', formato: null, valor: null, valorVerificado: false, esPago: null } },
    };
  };
  /** Un pendiente como lo deja la carga cuando su trámite aún no existía. */
  const sembrar = async (o: Parameters<typeof lectura>[0] & { auto?: string | null; esPago?: boolean | null; dias?: number } = {}): Promise<string> => {
    const { sql } = conexion;
    const l = lectura(o);
    const { auto = 'habilitado', esPago = true, dias = 1 } = o;
    n += 1;
    const [s] = await sql`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_nombre)
      VALUES ('comprobante_pago', 'a.pdf', 'application/pdf', 'k', ${`hash-15217-${n}`}, 1, 'prueba') RETURNING id`;
    const [c] = await sql`INSERT INTO flito_comprobantes (lote_id, soporte_id, estado, motivo_pendiente, tipo_documento, es_pago, concepto, placa_leida, vin_leido, id_flit_leido,
        valor, extraccion, extraccion_destino, evidencia, auto_estado, subido_por_id, subido_por_nombre, created_at)
      VALUES (gen_random_uuid(), ${s!.id as string}, 'pendiente', 'llave_no_cruza', 'recibo_derecho', ${esPago}, ${o.concepto ?? 'derecho'}, ${l.extraccion.placa.valor}, ${o.vin ?? null}, ${o.idFlit ?? null},
        90000, ${JSON.stringify(l.extraccion)}::jsonb, ${JSON.stringify(l.extraccionDestino)}::jsonb, ${JSON.stringify(l.evidencia)}::jsonb, ${auto}, ${usuario}, 'prueba', now() - ${`${dias} days`}::interval) RETURNING id`;
    return c!.id as string;
  };
  const fila = async (id: string) => (await conexion.sql`SELECT estado, tramite_id, cruce, motivo_pendiente, auto_fallos, auto_evaluado_en IS NOT NULL AS evaluado FROM flito_comprobantes WHERE id = ${id}`)[0]!;
  const descartar = (id: string) => conexion.sql`UPDATE flito_comprobantes SET estado = 'descartado', motivo_pendiente = NULL, descartado_por_id = ${usuario}, descartado_en = now(), descartado_motivo = 'repetido' WHERE id = ${id}`;
  const enLista = async (id: string) => {
    const { items } = await servicio.listar({ page: 1, pageSize: 200 });
    const { reintentoAutomatico, otroReciboIgual } = items.find((i) => i.id === id)!;
    return { reintentoAutomatico, otroReciboIgual };
  };
  const nada = { aplicado: 0, en_espera: 0, fallido: 0, fallo_interno: 0, omitido: 0 };
  const ESPERA = { reintentoAutomatico: true, otroReciboIgual: false };
  const REPETIDO = { reintentoAutomatico: false, otroReciboIgual: true };

  it('uno solo: cruza, guarda la sugerencia, aplica y audita', async () => {
    const id = await sembrar();
    expect(await enLista(id)).toEqual(ESPERA);
    expect(await r.reintentarPendientes()).toEqual({ ...nada, aplicado: 1 });
    expect(aplicarMock).toHaveBeenCalledExactlyOnceWith(id, expect.objectContaining({ tramiteId: tramite, concepto: 'derecho' }), expect.objectContaining({ userId: usuario, role: 'admin' }), { automatico: true });
    expect(await fila(id)).toMatchObject({ estado: 'aplicado', tramite_id: tramite, cruce: 'placa' });
    expect(await conexion.sql`SELECT user_email FROM audit_logs WHERE resource = 'flito_comprobante' AND resource_id = ${id}`).toEqual([{ user_email: 'sistema' }]);
  });

  it('dos en la misma corrida: ninguno se aplica y siguen elegibles; al descartar uno, el otro se aplica solo', async () => {
    const [a, b] = [await sembrar(), await sembrar({ placa: 'xyz-987' })];
    expect(await r.reintentarPendientes()).toEqual({ ...nada, en_espera: 2 });
    expect(aplicarMock).not.toHaveBeenCalled();
    for (const id of [a, b]) {
      expect(await enLista(id)).toEqual(REPETIDO);
      expect(await fila(id)).toMatchObject({ estado: 'pendiente', tramite_id: tramite, motivo_pendiente: 'llave_no_cruza', auto_fallos: 0, evaluado: true });
    }
    await descartar(b);
    expect(await enLista(a)).toEqual(ESPERA);
    expect(await enLista(b)).toEqual({ reintentoAutomatico: false, otroReciboIgual: false });
    expect(await r.reintentarPendientes()).toEqual({ ...nada, aplicado: 1 });
    expect(aplicarMock.mock.calls.map(([id]) => id)).toEqual([a]);
  });

  it.each([['ID FLIT', { idFlit: ID_FLIT }], ['VIN', { vin: 'VINSINTETICO15217' }]])('uno leído por placa y otro solo por %s: se encuentran a través del trámite', async (_q, llave) => {
    const [a, b] = [await sembrar({ dias: 2 }), await sembrar({ placa: null, ...llave })];
    expect(await r.reintentarPendientes()).toEqual({ ...nada, en_espera: 2 });
    for (const id of [a, b]) expect(await enLista(id)).toEqual(REPETIDO);
    expect(await servicio.detalle(a)).toMatchObject(REPETIDO);
  });

  it('cuentan el acumulado y lo desaplicado; no cuentan aplicados, descartados, otro concepto, otra placa ni lo que no es pago', async () => {
    const a = await sembrar();
    await descartar(await sembrar());
    await aplicarMock(await sembrar());
    await sembrar({ concepto: 'impuesto', auto: null });
    await sembrar({ placa: 'QWE456', auto: null });
    await sembrar({ placa: null, auto: null });
    await sembrar({ esPago: false, auto: null });
    expect(await enLista(a)).toEqual(ESPERA);
    for (const auto of [null, 'bloqueado']) {
      const otro = await sembrar({ auto });
      expect(await enLista(a), String(auto)).toEqual(REPETIDO);
      await descartar(otro);
    }
  });

  it('con el cron o la aplicación automática apagados, `reintentoAutomatico` es falso', async () => {
    const a = await sembrar();
    env.COMPROBANTES_REINTENTO_CRON_ENABLED = false;
    expect((await enLista(a)).reintentoAutomatico).toBe(false);
    env.COMPROBANTES_REINTENTO_CRON_ENABLED = true;
    env.COMPROBANTES_AUTO_APLICAR = '0';
    expect((await enLista(a)).reintentoAutomatico).toBe(false);
  });

  it('un rechazo de negocio suma y al tercero sale; un fallo interno no suma', async () => {
    const a = await sembrar();
    aplicarMock.mockRejectedValue(new Error('conexión perdida'));
    expect(await r.reintentarPendientes()).toEqual({ ...nada, fallo_interno: 1 });
    expect((await fila(a)).auto_fallos).toBe(0);
    aplicarMock.mockRejectedValue(new servicio.ComprobanteError(409, 'ya_pagado' as never, 'no'));
    for (const fallos of [1, 2, 3]) {
      expect(await r.reintentarPendientes()).toEqual({ ...nada, fallido: 1 });
      expect((await fila(a)).auto_fallos).toBe(fallos);
    }
    expect(await r.reintentarPendientes()).toEqual(nada);
  });

  describe('fallos nuestros seguidos de una fila', () => {
    const S3 = new Error('S3 caído');
    const internos = async (id: string) => (await conexion.sql`SELECT auto_fallos_internos AS n FROM flito_comprobantes WHERE id = ${id}`)[0]!.n;
    const haceHoras = (id: string, h: number) => conexion.sql`UPDATE flito_comprobantes SET auto_evaluado_en = now() - ${`${h} hours`}::interval WHERE id = ${id}`;

    it('suben de uno en uno; al tercero la fila se intenta cada 24 h, sin gastar intento ni cambiar lo que dice la pantalla', async () => {
      const a = await sembrar();
      aplicarMock.mockRejectedValue(S3);
      for (const n of [1, 2, 3]) {
        expect(await r.reintentarPendientes()).toEqual({ ...nada, fallo_interno: 1 });
        expect(await internos(a)).toBe(n);
      }
      expect(await r.reintentarPendientes()).toEqual(nada);
      await haceHoras(a, 23);
      expect(await r.reintentarPendientes()).toEqual(nada);
      expect(await enLista(a)).toEqual(ESPERA);
      expect((await fila(a)).auto_fallos).toBe(0);
      await haceHoras(a, 25);
      expect(await r.reintentarPendientes()).toEqual({ ...nada, fallo_interno: 1 });
      expect(await internos(a)).toBe(4);
      expect(await r.reintentarPendientes()).toEqual(nada);
    });

    it('vuelven a 0 al aplicar, al quedar en espera y con un rechazo de negocio', async () => {
      const [aplicada, enEspera, rechazada] = [await sembrar(), await sembrar({ placa: 'AAA111' }), await sembrar({ concepto: 'logistica' })];
      await conexion.sql`UPDATE flito_comprobantes SET auto_fallos_internos = 2`;
      const aplicar = aplicarMock.getMockImplementation()!;
      aplicarMock.mockImplementation(async (id: string) => {
        if (id === rechazada) throw new servicio.ComprobanteError(409, 'tramite_liquidado' as never, 'no');
        return aplicar(id);
      });
      expect(await r.reintentarPendientes()).toEqual({ ...nada, aplicado: 1, en_espera: 1, fallido: 1 });
      for (const id of [aplicada, enEspera, rechazada]) expect(await internos(id)).toBe(0);
    });

    it('en una corrida cortada no se suman; los de una fila que ni se pudo evaluar, sí', async () => {
      const ids: string[] = [];
      for (const concepto of ['derecho', 'logistica', 'tramite_digital']) ids.push(await sembrar({ concepto }));
      aplicarMock.mockRejectedValue(S3);
      expect(await r.reintentarPendientes()).toEqual({ ...nada, fallo_interno: 3 });
      for (const id of ids) expect(await internos(id)).toBe(0);

      await descartar(ids[1]!); await descartar(ids[2]!);
      // Un campo que no es texto rompe el cruce antes de llegar a `aplicar`.
      await conexion.sql`UPDATE flito_comprobantes SET extraccion = jsonb_set(extraccion, '{placa,valor}', '5') WHERE id = ${ids[0]!}`;
      aplicarMock.mockClear();
      expect(await r.reintentarPendientes()).toEqual({ ...nada, fallo_interno: 1 });
      expect(aplicarMock).not.toHaveBeenCalled();
      expect(await internos(ids[0]!)).toBe(1);
      expect((await fila(ids[0]!)).evaluado).toBe(true);
    });
  });

  it('orden: primero los nunca evaluados y luego los evaluados hace más tiempo; fuera los de más de 60 días', async () => {
    const [viejo, reciente, nuevo] = [await sembrar({ placa: 'AAA111' }), await sembrar({ placa: 'BBB222' }), await sembrar({ placa: 'CCC333' })];
    await sembrar({ placa: 'DDD444', dias: 61 });
    await conexion.sql`UPDATE flito_comprobantes SET auto_evaluado_en = now() - interval '2 hours' WHERE id = ${viejo}`;
    await conexion.sql`UPDATE flito_comprobantes SET auto_evaluado_en = now() - interval '1 hour' WHERE id = ${reciente}`;
    expect(await r.reintentarPendientes()).toEqual({ ...nada, en_espera: 3 });
    const orden = await conexion.sql`SELECT id FROM flito_comprobantes WHERE auto_evaluado_en > now() - interval '30 minutes' ORDER BY auto_evaluado_en`;
    expect(orden.map((f) => f.id)).toHaveLength(3);
    expect(orden[0]!.id).toBe(nuevo);
  });

  it('script: informa y aplica con las mismas consultas; el repetido no procede, tampoco si el otro llegó después del informe', async () => {
    const [solo, x, y] = [await sembrar({ auto: null, placa: 'AAA111' }), await sembrar({ auto: null }), await sembrar({ auto: null })];
    leerDeNuevoMock.mockImplementation(async (id: string) => {
      const l = lectura(id === solo ? { placa: 'AAA111' } : {});
      if (id === solo) l.evidencia.placas = { claude: 'AAA111', local: 'AAA111' as never, nombre: null };
      const cruce = await cruzarLectura(l.extraccion as never);
      return { fila: { id, tramiteId: null, cruce: null, autoEstado: null, detallePendiente: null, conConfirmados: false, createdAt: new Date() }, lectura: l, cruce };
    });
    const filas = await script.informar();
    expect(Object.fromEntries(filas.map((f) => [f.id, `${f.grupo}: ${f.razon}`]))).toEqual({
      [solo]: 'espera: llave_no_cruza', [x]: 'no_procede: otro_recibo_igual', [y]: 'no_procede: otro_recibo_igual',
    });
    await descartar(y);
    const lista = script.contenidoLista(await script.informar());
    const orden = { lista: lista.texto, huella: lista.huella, grupos: ['aplicar', 'espera'] as const, usuarioId: usuario };
    const cero = { aplicado: 0, habilitado: 0, cambio_el_resultado: 0, omitido: 0, fallido: 0 };
    const tardio = await sembrar({ auto: 'habilitado' });
    expect(await script.aplicarLista(orden)).toEqual({ ...cero, habilitado: 1, cambio_el_resultado: 1 });
    expect(aplicarMock).not.toHaveBeenCalled();
    expect((await conexion.sql`SELECT auto_estado FROM flito_comprobantes WHERE id = ${solo}`)[0]!.auto_estado).toBe('habilitado');
    await descartar(tardio);
    expect(await script.aplicarLista(orden)).toEqual({ ...cero, aplicado: 1, omitido: 1 });
    expect(aplicarMock.mock.calls.map(([id]) => id)).toEqual([x]);
  });
});
