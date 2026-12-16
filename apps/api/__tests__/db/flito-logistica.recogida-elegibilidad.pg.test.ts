// Épica #15021 (ADR-0062 a.1; diseño §3.3) — entrada a la logística y documentos esperados, contra PostgreSQL de verdad
// dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL): entrada derivada, [P-C], cierres históricos,
// placa sin resucitar y materialización idempotente. Épica #15055, B1a (ADR-0063 §Reglas 2 y 3): documentos esperados
// del catálogo (`D`), materializados de claves inactivas, trámite que ya salió, 409 de clave inactiva y hermanas de `D`.
// B1b (§Reglas 2 y 5): sin placa por tipo de trámite, virtuales solicitadas, `clavesTramite` y `catalogoDocumentos`.
import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';
import request from 'supertest';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));

const { HAY_BASE, compania, conMundo, documento, lt, parametros, placa, placaPorDefecto, rechazo, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { db } = await import('../../src/db/client.js');
const { clasificarLlaves } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { asegurarDocumentos, DocumentoCatalogoInactivoError } = await import('../../src/modules/flito-logistica/flito-logistica.elegibilidad.js');
const { poolHoy } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { testToken } = await import('../helpers/auth.js');
const { default: parametrizacionRoutes } = await import('../../src/modules/flito-parametrizacion/flito-parametrizacion.routes.js');

const app = express();
app.use(express.json());
app.use('/api/flito/parametrizacion', parametrizacionRoutes);

type Llave = { tramiteId: string; tipoDocumento: string };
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

describe.skipIf(!HAY_BASE)('Épica #15055 B1b — placa: ya no por tipo de trámite (ADR-0063 §Reglas 5), sin resucitar', () => {
  it('la lista obsoleta `tipos_tramite_con_placa` se ignora: un Traspaso solo espera la LT (sin placa virtual)', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      await m.tx`UPDATE flito_logistica_recogida_parametros SET tipos_tramite_con_placa = ARRAY['Traspaso']::text[]`;
      const traspaso = await tramite(m, { tipoTramite: 'Traspaso' });
      const [l, p] = await enPool([lt(traspaso), placa(traspaso)]);
      expect(l?.situacion).toBe('por_enviar');
      expect(p).toBeNull();
      const hoy = await poolHoy({ companiaIds: [m.ciaA] });
      expect(hoy.documentos.filter((d) => d.tramiteId === traspaso).map((d) => d.tipoDocumento)).toEqual(['licencia_transito']);
    });
  });

  it('una placa ya materializada en `generado` sigue esperada; la de un trámite cuya licencia ya salió no resucita', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      await placaPorDefecto(m);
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
  it('es idempotente, copia organismo, compañía, vehículo, placa y proveedor vigente, y materializa la placa hermana (de `D`)', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      await placaPorDefecto(m);
      const t = await tramite(m);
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

describe.skipIf(!HAY_BASE)('Épica #15055 B1a — documentos esperados del catálogo (ADR-0063 §Reglas 2 y 3)', () => {
  /** Una entrada nueva del catálogo, dentro de la transacción del test. */
  async function entrada(m: MundoRecogida, o: { porDefecto?: boolean; activo?: boolean; orden?: number } = {}) {
    const clave = `doc_${sello()}`;
    await m.tx`INSERT INTO flito_logistica_documentos_catalogo (clave, nombre, activo, por_defecto, orden)
      VALUES (${clave}, ${`Documento ${clave}`}, ${o.activo ?? true}, ${o.porDefecto ?? false}, ${o.orden ?? 15})`;
    return clave;
  }
  const de = (tramiteId: string, tipoDocumento: string): Llave => ({ tramiteId, tipoDocumento });

  it('una entrada por defecto se espera como virtual en todo trámite que no ha salido, con su nombre y orden; una no por defecto, no', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const soat = await entrada(m, { porDefecto: true, orden: 15 });
      const extra = await entrada(m, { porDefecto: false });
      const t = await tramite(m);
      const [l, s, x] = await enPool([lt(t), de(t, soat), de(t, extra)]);
      expect(l?.situacion).toBe('por_enviar');
      expect(s).toMatchObject({ situacion: 'por_enviar', documentoId: null, nombreDocumento: `Documento ${soat}`, ordenDocumento: 15 });
      expect(x).toBeNull();
      // En «Hoy», en el orden del catálogo (LT 10, la nueva 15) y con el nombre en la faceta.
      const hoy = await poolHoy({ companiaIds: [m.ciaA] });
      const delTramite = hoy.documentos.filter((d) => d.tramiteId === t);
      expect(delTramite.map((d) => [d.tipoDocumento, d.nombreDocumento, d.ordenDocumento]))
        .toEqual([['licencia_transito', 'Licencia de tránsito', 10], [soat, `Documento ${soat}`, 15]]);
      expect(hoy.facetas.tiposDocumento.find((f) => f.tipo === soat)).toMatchObject({ nombre: `Documento ${soat}` });
    });
  });

  it('LT sin la marca de por defecto: no hay virtual de LT, pero una LT ya en `generado` sigue esperada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const soat = await entrada(m, { porDefecto: true });
      await m.tx`UPDATE flito_logistica_documentos_catalogo SET por_defecto = false WHERE clave = 'licencia_transito'`;
      const virtual = await tramite(m);
      const materializada = await tramite(m);
      await documento(m, materializada, { estado: 'generado' });
      const [lv, sv, lm] = await enPool([lt(virtual), de(virtual, soat), lt(materializada)]);
      expect(lv).toBeNull();
      expect(sv?.situacion).toBe('por_enviar');
      expect(lm?.situacion).toBe('por_enviar');
    });
  });

  it('un documento materializado de una entrada inactiva sigue en el pool; un trámite que ya salió no recibe virtuales nuevos', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const apagada = await entrada(m, { activo: false });
      const conFila = await tramite(m);
      await m.tx`INSERT INTO flito_logistica_documentos (tramite_id, tipo, estado, organismo_codigo, compania_id, vehiculo_id)
        SELECT t.id, ${apagada}, 'generado', t.organismo_codigo, t.compania_id, t.vehiculo_id FROM flito_tramites t WHERE t.id = ${conFila}`;
      const soat = await entrada(m, { porDefecto: true });
      const salio = await tramite(m);
      await documento(m, salio, { estado: 'recogido' });
      const [a, l, s] = await enPool([de(conFila, apagada), lt(salio), de(salio, soat)]);
      expect(a).toMatchObject({ situacion: 'por_enviar', nombreDocumento: `Documento ${apagada}` });
      expect(l).toBeNull();
      expect(s).toBeNull();
    });
  });

  it('trámite con un documento ya salido y otro aún en `generado`: sigue en el pool, pero sin virtuales de `D`', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const soat = await entrada(m, { porDefecto: true });
      const mixto = await tramite(m);
      await documento(m, mixto, { estado: 'recogido' });
      await documento(m, mixto, { tipo: 'placa', estado: 'generado' });
      const [placa, s] = await enPool([{ tramiteId: mixto, tipoDocumento: 'placa' }, de(mixto, soat)]);
      expect(placa).not.toBeNull();
      expect(s).toBeNull();
    });
  });

  it('asegurarDocumentos: crea las hermanas de `D` que falten; clave inactiva sin fila → 409 (salvo lo físico); con fila, la devuelve', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const soat = await entrada(m, { porDefecto: true });
      const apagada = await entrada(m, { activo: false });
      const t = await tramite(m);
      const r = await db.transaction((tx) => asegurarDocumentos(tx, [lt(t)]));
      expect(r.ids.has(clave(de(t, soat)))).toBe(true);
      const tipos = (await m.tx`SELECT tipo FROM flito_logistica_documentos WHERE tramite_id = ${t} ORDER BY tipo`).map((d) => d.tipo);
      expect(tipos.sort()).toEqual(['licencia_transito', soat].sort());

      const e = await rechazo(db.transaction((tx) => asegurarDocumentos(tx, [de(t, apagada)])));
      expect(e).toBeInstanceOf(DocumentoCatalogoInactivoError);
      expect(e).toMatchObject({ status: 409, codigo: 'DOCUMENTO_CATALOGO_INACTIVO' });
      const desconocida = await rechazo(db.transaction((tx) => asegurarDocumentos(tx, [de(t, 'no_existe_en_catalogo')], { fisico: true })));
      expect(desconocida).toBeInstanceOf(DocumentoCatalogoInactivoError);

      const fisico = await db.transaction((tx) => asegurarDocumentos(tx, [de(t, apagada)], { fisico: true }));
      expect(fisico.ids.has(clave(de(t, apagada)))).toBe(true);
      // Con fila previa se devuelve aunque la entrada esté inactiva.
      const otraVez = await db.transaction((tx) => asegurarDocumentos(tx, [de(t, apagada)]));
      expect(otraVez.ids.get(clave(de(t, apagada)))).toBe(fisico.ids.get(clave(de(t, apagada))));
    });
  });

  it('B1b: la placa por defecto en el catálogo se espera junto a los demás de `D`; desactivada, desaparece', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      await placaPorDefecto(m);
      const soat = await entrada(m, { porDefecto: true });
      const t = await tramite(m, { tipoTramite: 'Matrícula' });
      const [l, p, s] = await enPool([lt(t), placa(t), de(t, soat)]);
      expect([l?.situacion, p?.situacion, s?.situacion]).toEqual(['por_enviar', 'por_enviar', 'por_enviar']);
      // Desactivar exige quitar «por defecto» (CHECK `ck_flito_log_doc_cat_defecto_activo`).
      await m.tx`UPDATE flito_logistica_documentos_catalogo SET activo = false, por_defecto = false WHERE clave = 'placa'`;
      const [p2] = await enPool([placa(t)]);
      expect(p2).toBeNull();
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15055 B1b — virtuales solicitadas, `clavesTramite` y `catalogoDocumentos` (ADR-0063 §Reglas 2)', () => {
  async function entrada(m: MundoRecogida, o: { porDefecto?: boolean; activo?: boolean; orden?: number } = {}) {
    const clave = `doc_${sello()}`;
    await m.tx`INSERT INTO flito_logistica_documentos_catalogo (clave, nombre, activo, por_defecto, orden)
      VALUES (${clave}, ${`Documento ${clave}`}, ${o.activo ?? true}, ${o.porDefecto ?? false}, ${o.orden ?? 15})`;
    return clave;
  }
  const de = (tramiteId: string, tipoDocumento: string): Llave => ({ tramiteId, tipoDocumento });
  const solicitadas = async (llaves: Llave[]) => {
    const pool = await clasificarLlaves(db, llaves, { solicitadas: true });
    return llaves.map((l) => pool.get(clave(l)) ?? null);
  };

  it('una clave activa no por defecto, pedida sin fila: virtual `por_enviar` solo con `solicitadas`; inactiva o desconocida, no', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const extra = await entrada(m, { orden: 15 });
      const apagada = await entrada(m, { activo: false });
      const t = await tramite(m);
      // Sin `solicitadas` (lote, tramos, «Hoy»): no existe.
      expect(await enPool([de(t, extra)])).toEqual([null]);
      const [x, a, d, l] = await solicitadas([de(t, extra), de(t, apagada), de(t, 'no_existe_en_catalogo'), lt(t)]);
      expect(x).toMatchObject({ situacion: 'por_enviar', documentoId: null, nombreDocumento: `Documento ${extra}`, ordenDocumento: 15 });
      expect(a).toBeNull();
      expect(d).toBeNull();
      expect(l?.situacion).toBe('por_enviar');
      // `clavesTramite` no cuenta lo solicitado: solo lo que el trámite ya tiene.
      expect(x!.clavesTramite).toEqual(['licencia_transito']);
    });
  });

  it('pedida con fila en otro estado: sigue la regla de los materializados (no aparece); un trámite fuera de logística no entra', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const extra = await entrada(m);
      const t = await tramite(m);
      await m.tx`INSERT INTO flito_logistica_documentos (tramite_id, tipo, estado, organismo_codigo, compania_id, vehiculo_id)
        SELECT t.id, ${extra}, 'recogido', t.organismo_codigo, t.compania_id, t.vehiculo_id FROM flito_tramites t WHERE t.id = ${t}`;
      const sinAprobar = await tramite(m, { flitEstado: 'En proceso' });
      const [x, s] = await solicitadas([de(t, extra), de(sinAprobar, extra)]);
      expect(x).toBeNull();
      expect(s).toBeNull();
    });
  });

  it('«Hoy»: `clavesTramite` (materializadas en cualquier estado + virtuales de `D`), igual en todas las filas; `catalogoDocumentos` activos por orden y nombre', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const soat = await entrada(m, { porDefecto: true, orden: 15 });
      const apagada = await entrada(m, { activo: false, orden: 1 });
      const t = await tramite(m);
      await documento(m, t, { tipo: 'placa', estado: 'generado' });
      const hoy = await poolHoy({ companiaIds: [m.ciaA] });
      const filas = hoy.documentos.filter((d) => d.tramiteId === t);
      expect(filas.map((d) => d.tipoDocumento).sort()).toEqual(['licencia_transito', 'placa', soat].sort());
      const esperadas = ['licencia_transito', soat, 'placa'].sort();
      for (const f of filas) expect([...f.clavesTramite].sort()).toEqual(esperadas);

      // Trámite que ya salió: sin virtuales de `D`, pero sus claves materializadas (en cualquier estado) cuentan.
      const salio = await tramite(m);
      await documento(m, salio, { estado: 'recogido' });
      await documento(m, salio, { tipo: 'placa', estado: 'generado' });
      const deSalio = (await poolHoy({ companiaIds: [m.ciaA] })).documentos.filter((d) => d.tramiteId === salio);
      expect(deSalio.map((d) => d.tipoDocumento)).toEqual(['placa']);
      expect([...deSalio[0]!.clavesTramite].sort()).toEqual(['licencia_transito', 'placa']);

      const activos = (await m.tx`SELECT clave FROM flito_logistica_documentos_catalogo WHERE activo ORDER BY orden, nombre`).map((c) => c.clave);
      expect(hoy.catalogoDocumentos.map((c) => c.clave)).toEqual(activos);
      expect(hoy.catalogoDocumentos.map((c) => c.clave)).not.toContain(apagada);
      expect(hoy.catalogoDocumentos.find((c) => c.clave === soat)).toMatchObject({ nombre: `Documento ${soat}`, activo: true, porDefecto: true, orden: 15 });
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
