// Épica #15021 (ADR-0062 a.1; diseño §3.3) — entrada a la logística y documentos esperados, contra PostgreSQL de verdad
// dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL): entrada derivada, [P-C], cierres históricos,
// placa sin resucitar y materialización idempotente.
import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));

const { HAY_BASE, compania, conMundo, documento, lt, parametros, placa, tramite } = await import('../helpers/recogida-mundo.js');
const { db } = await import('../../src/db/client.js');
const { clasificarLlaves } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { asegurarDocumentos } = await import('../../src/modules/flito-logistica/flito-logistica.elegibilidad.js');
const { testToken } = await import('../helpers/auth.js');
const { default: parametrizacionRoutes } = await import('../../src/modules/flito-parametrizacion/flito-parametrizacion.routes.js');

const app = express();
app.use(express.json());
app.use('/api/flito/parametrizacion', parametrizacionRoutes);

type Llave = ReturnType<typeof lt> | ReturnType<typeof placa>;
const clave = (l: Llave) => `${l.tramiteId}|${l.tipoDocumento}`;
const HORA = 3_600_000;

async function enPool(llaves: Llave[]) {
  const pool = await clasificarLlaves(db, llaves);
  return llaves.map((l) => pool.get(clave(l)) ?? null);
}

describe.skipIf(!HAY_BASE)('Épica #15021 — entrada a la logística (tramiteEnLogisticaSql)', () => {
  it('un trámite aprobado de una compañía con la logística encendida entra a «Hoy» por enviar, con su fecha de aprobación', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const aprobado = new Date(Date.now() - 2 * HORA);
      const t = await tramite(m, { aprobado });
      const [d] = await enPool([lt(t)]);
      expect(d).toMatchObject({ situacion: 'por_enviar', companiaId: m.ciaA, proveedorLogisticaId: m.A, documentoId: null });
      expect(d!.entroEn.getTime()).toBe(aprobado.getTime());
    });
  });

  it('no entran: sin aprobar, retenido, de compañía autogestionada, anulado ni sin compañía', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const autogestionada = await compania(m.tx, m.A, { autogestionable: true });
      const sinAprobar = await tramite(m, { flitEstado: 'En proceso' });
      const retenido = await tramite(m);
      await m.tx`UPDATE flito_tramites SET retenido = true WHERE id = ${retenido}`;
      const deAutogestionada = await tramite(m, { cia: autogestionada });
      const anulado = await tramite(m, { estado: 'anulado' });
      const sinCompania = await tramite(m, { cia: null });
      expect(await enPool([sinAprobar, retenido, deAutogestionada, anulado, sinCompania].map(lt))).toEqual([null, null, null, null, null]);
    });
  });

  it('[P-C] con la logística encendida hace poco, lo aprobado antes no entra y lo aprobado después sí', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const habilitadaEn = new Date(Date.now() - HORA);
      const recien = await compania(m.tx, m.A, { habilitadaEn });
      const antes = await tramite(m, { cia: recien, aprobado: new Date(Date.now() - 3 * HORA) });
      const despues = await tramite(m, { cia: recien, aprobado: new Date(Date.now() - HORA / 2) });
      // Sin fecha de aprobación cuenta `created_at` (ahora): entra.
      const sinFecha = await tramite(m, { cia: recien, aprobado: null });
      // Compañía que ya estaba encendida (NULL = sin restricción): su histórico lo cubre la depuración, no [P-C].
      const viejoDeEncendida = await tramite(m, { aprobado: new Date('2025-01-15T15:00:00Z') });
      const [a, d, s, v] = await enPool([lt(antes), lt(despues), lt(sinFecha), lt(viejoDeEncendida)]);
      expect(a).toBeNull();
      expect(d?.situacion).toBe('por_enviar');
      expect(s?.situacion).toBe('por_enviar');
      expect(v?.situacion).toBe('por_enviar');
    });
  });

  it('un cierre histórico vivo saca el trámite de «Hoy»; reabierto, vuelve', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m, { aprobado: new Date('2024-06-01T15:00:00Z') });
      await m.tx`INSERT INTO flito_logistica_cierres_historicos (tramite_id, lote, motivo, criterio) VALUES (${t}, 'prueba', 'Cerrado en prueba', 'prueba')`;
      expect(await enPool([lt(t)])).toEqual([null]);
      await m.tx`UPDATE flito_logistica_cierres_historicos SET revertido_en = now(), revertido_por_id = ${m.operador}, motivo_reversion = 'Reabierto'
        WHERE tramite_id = ${t}`;
      expect((await enPool([lt(t)]))[0]?.situacion).toBe('por_enviar');
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 — placa (Q1): se espera si el tipo está en la lista, sin resucitar', () => {
  it('con la LT pendiente se esperan la LT y la placa; un tipo fuera de la lista solo lleva LT', async () => {
    await conMundo(async (m) => {
      await parametros(m, { tipos: ['Traspaso'] });
      const conPlaca = await tramite(m, { tipoTramite: 'Traspaso' });
      const sinPlaca = await tramite(m, { tipoTramite: 'Radicación de cuenta' });
      const [l1, p1, l2, p2] = await enPool([lt(conPlaca), placa(conPlaca), lt(sinPlaca), placa(sinPlaca)]);
      expect(l1?.situacion).toBe('por_enviar');
      expect(p1?.situacion).toBe('por_enviar');
      expect(l2?.situacion).toBe('por_enviar');
      expect(p2).toBeNull();
    });
  });

  it('agregar el tipo a la lista no resucita la placa de un trámite cuya licencia ya salió; una placa ya en `generado` sí sigue', async () => {
    await conMundo(async (m) => {
      await parametros(m, { tipos: ['Traspaso'] });
      const salio = await tramite(m, { tipoTramite: 'Traspaso' });
      await documento(m, salio, { estado: 'recogido' });
      const conFila = await tramite(m, { tipoTramite: 'Traspaso' });
      await documento(m, conFila, { estado: 'recogido' });
      await documento(m, conFila, { tipo: 'placa', estado: 'generado' });
      const [l, p, pFila] = await enPool([lt(salio), placa(salio), placa(conFila)]);
      expect(l).toBeNull();
      expect(p).toBeNull();
      expect(pFila?.situacion).toBe('por_enviar');
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 — materialización al primer toque (asegurarDocumentos)', () => {
  it('es idempotente, copia organismo, compañía, vehículo, placa y proveedor vigente, y materializa la placa hermana', async () => {
    await conMundo(async (m) => {
      await parametros(m, { tipos: ['Traspaso'] });
      const t = await tramite(m, { tipoTramite: 'Traspaso' });
      const primera = await db.transaction((tx) => asegurarDocumentos(tx, [lt(t)]));
      const segunda = await db.transaction((tx) => asegurarDocumentos(tx, [lt(t), lt(t)]));
      expect(segunda.ids.get(clave(lt(t)))).toBe(primera.ids.get(clave(lt(t))));
      const docs = await m.tx`SELECT d.tipo, d.estado, d.organismo_codigo, d.compania_id, d.proveedor_logistica_id,
          d.vehiculo_id = t.vehiculo_id AS mismo_vehiculo, d.identificador = v.plate AS identificador_es_placa
        FROM flito_logistica_documentos d JOIN flito_tramites t ON t.id = d.tramite_id JOIN vehicles v ON v.id = t.vehiculo_id
        WHERE d.tramite_id = ${t} ORDER BY d.tipo`;
      expect(docs.map((d) => ({ ...d }))).toEqual([
        { tipo: 'licencia_transito', estado: 'generado', organismo_codigo: m.orgRuta, compania_id: m.ciaA, proveedor_logistica_id: m.A, mismo_vehiculo: true, identificador_es_placa: true },
        { tipo: 'placa', estado: 'generado', organismo_codigo: m.orgRuta, compania_id: m.ciaA, proveedor_logistica_id: m.A, mismo_vehiculo: true, identificador_es_placa: true },
      ]);
    });
  });

  it('un trámite sin organismo no se materializa: vuelve en `sinDatos`', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m, { org: null });
      const r = await db.transaction((tx) => asegurarDocumentos(tx, [lt(t)]));
      expect(r.sinDatos).toEqual([lt(t)]);
      expect(r.ids.size).toBe(0);
      expect((await m.tx`SELECT count(*)::int AS n FROM flito_logistica_documentos WHERE tramite_id = ${t}`)[0]!.n).toBe(0);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 [P-C] — el PATCH de compañía fija `logistica_habilitada_en` al encender la logística', () => {
  it('autogestionada → encendida: fija la fecha (lo aprobado antes no entra); reenviar `false` u otro campo no la mueve', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const cia = await compania(m.tx, m.A, { autogestionable: true });
      const previo = await tramite(m, { cia, aprobado: new Date(Date.now() - 2 * HORA) });
      const auth = `Bearer ${await testToken({ sub: m.operador, role: 'admin', funciones: ['parametrizacion.companias.autogestion', 'parametrizacion.companias.editar'] })}`;
      // Crudo: con drizzle sobre la misma conexión, postgres-js entrega el timestamptz como texto.
      const habilitada = async () => {
        const h = (await m.tx`SELECT logistica_habilitada_en AS h FROM clients WHERE id = ${cia}`)[0]!.h as string | Date | null;
        return h === null ? null : new Date(h);
      };

      const r = await request(app).patch(`/api/flito/parametrizacion/companias/${cia}`).set('Authorization', auth).send({ logisticaAutogestionable: false });
      expect(r.status).toBe(200);
      const fijada = await habilitada();
      expect(fijada).not.toBeNull();
      expect(Math.abs(fijada!.getTime() - Date.now())).toBeLessThan(5 * 60_000);
      expect(await enPool([lt(previo)])).toEqual([null]);

      await request(app).patch(`/api/flito/parametrizacion/companias/${cia}`).set('Authorization', auth).send({ logisticaAutogestionable: false }).expect(200);
      await request(app).patch(`/api/flito/parametrizacion/companias/${cia}`).set('Authorization', auth).send({ logisticaPermiteParcial: true }).expect(200);
      expect((await habilitada())!.getTime()).toBe(fijada!.getTime());
    });
  });

  it('una compañía que ya estaba encendida no recibe fecha (NULL = sin restricción)', async () => {
    await conMundo(async (m) => {
      const auth = `Bearer ${await testToken({ sub: m.operador, role: 'admin', funciones: ['parametrizacion.companias.autogestion'] })}`;
      await request(app).patch(`/api/flito/parametrizacion/companias/${m.ciaA}`).set('Authorization', auth).send({ logisticaAutogestionable: false }).expect(200);
      expect((await m.tx`SELECT logistica_habilitada_en AS h FROM clients WHERE id = ${m.ciaA}`)[0]!.h).toBeNull();
    });
  });
});
