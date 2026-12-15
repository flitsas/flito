// Épica #15021 (ADR-0062 L1; diseño §3.7) — Acciones en lote contra PostgreSQL de verdad, dentro de una transacción con
// ROLLBACK (se SALTA sin TEST_DATABASE_URL): la matriz de §3.7 (se aplica lo que se puede y lo demás vuelve omitido con
// su motivo, también `en_ot` en «Volver a pendientes»), el motivo obligatorio, AC4 (la placa hermana sigue esperada),
// «Lo gestiona el cliente» deshecho después de 30 días, y la decisión A del hilo sobre la reversa (RN-08).
import { describe, it, expect, vi } from 'vitest';
import {
  EstadoDocumentoLogistica,
  type AccionDocumentosRecogida, type LlaveDocumento, type MotivoOmision, type SituacionHoy,
} from '@operaciones/shared-types';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
// `flito-logistica.service.js` (la reversa) arrastra almacenamiento, PDF y tarifas: fuera de este test.
vi.mock('../../src/services/storage.js', () => ({
  uploadEntityDocument: vi.fn().mockResolvedValue('k'), presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn(),
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica.acta-pdf.js', () => ({ generarActaPdf: vi.fn().mockResolvedValue('pdf') }));
vi.mock('../../src/modules/flito-parametrizacion/flito-tarifas.service.js', () => ({
  tarifaDe: vi.fn().mockResolvedValue({ valor: 18500, origen: 'generica', vigenciaId: null }),
}));

const { HAY_BASE, conMundo, conteos, ctxDe, documento, lt, parametros, placa, placaPorDefecto, rechazo, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { db } = await import('../../src/db/client.js');
const { aplicarAccionDocumentos, omisionDeAccion } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.acciones.js');
const { enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js');
const { clasificarLlaves } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { reversar } = await import('../../src/modules/flito-logistica/flito-logistica.service.js');
const { recibirPorCorreo } = await import('../../src/modules/flito-logistica/flito-logistica-tramos-auto.service.js');

const aplicar = (m: MundoRecogida, accion: AccionDocumentosRecogida, documentos: LlaveDocumento[], motivo?: string) =>
  aplicarAccionDocumentos({ accion, documentos, motivo }, ctxDe(m));

async function situacion(l: LlaveDocumento): Promise<SituacionHoy | null> {
  return (await clasificarLlaves(db, [l])).get(`${l.tramiteId}|${l.tipoDocumento}`)?.situacion ?? null;
}

/** Estado del documento LT del trámite, sus exclusiones (vivas y revertidas) y sus eventos. Orden alfabético: `now()` es el mismo en la transacción. */
async function huella(m: MundoRecogida, tramiteId: string) {
  const [d] = await m.tx`SELECT d.estado, d.acta_organismo_pendiente AS acta, d.motivo,
      (SELECT string_agg(e.tipo, ',' ORDER BY e.tipo) FROM flito_logistica_recogida_exclusiones e WHERE e.documento_id = d.id AND e.revertida_en IS NULL) AS vivas,
      (SELECT string_agg(e.tipo, ',' ORDER BY e.tipo) FROM flito_logistica_recogida_exclusiones e WHERE e.documento_id = d.id AND e.revertida_en IS NOT NULL) AS revertidas,
      (SELECT string_agg(ev.tipo, ',' ORDER BY ev.tipo) FROM flito_logistica_documento_eventos ev WHERE ev.documento_id = d.id) AS eventos
    FROM flito_logistica_documentos d WHERE d.tramite_id = ${tramiteId} AND d.tipo = 'licencia_transito'`;
  return d ? { ...d } : null;
}

/** ADR-0063 §Reglas 2: una clave activa del catálogo que NO es por defecto (las «solicitadas» solo cuentan en el envío). */
async function claveNoPorDefecto(m: MundoRecogida): Promise<string> {
  const clave = `doc_${sello()}`;
  await m.tx`INSERT INTO flito_logistica_documentos_catalogo (clave, nombre, activo, por_defecto, orden)
    VALUES (${clave}, ${`Documento ${clave}`}, true, false, 15)`;
  return clave;
}

const filasDe = async (m: MundoRecogida, tramiteId: string, tipo: string): Promise<number> =>
  (await m.tx`SELECT count(*)::int AS n FROM flito_logistica_documentos WHERE tramite_id = ${tramiteId} AND tipo = ${tipo}`)[0]!.n as number;

const ORDEN = ['porEnviar', 'enOt', 'inHouse', 'correo', 'fuera', 'sinProv', 'sinOrg', 'recogido'] as const;
type Caso = (typeof ORDEN)[number];

/** Un documento en cada situación de §3.5 (y uno que ya no está pendiente). */
async function escenario(m: MundoRecogida): Promise<Record<Caso, string>> {
  await parametros(m);
  const t: Record<Caso, string> = {
    porEnviar: await tramite(m), enOt: await tramite(m), inHouse: await tramite(m), correo: await tramite(m),
    fuera: await tramite(m, { org: m.orgFuera }), sinProv: await tramite(m, { cia: m.ciaSinProveedor }),
    sinOrg: await tramite(m, { org: null }), recogido: await tramite(m),
  };
  await documento(m, t.recogido, { estado: 'recogido' });
  await enviarRecogida({ documentos: [lt(t.enOt)], asignaciones: [{ organismoCodigo: m.orgRuta, proveedorLogisticaId: m.A, mensajeroId: m.mensajeroA }] }, ctxDe(m));
  await aplicar(m, 'in_house', [lt(t.inHouse)], 'Lo trae el cliente');
  await aplicar(m, 'por_correo', [lt(t.correo)], 'Llega por correo');
  return t;
}

/** La matriz de §3.7: lo que se omite (con su motivo) y en qué situación queda lo aplicado. */
const MATRIZ: Record<AccionDocumentosRecogida, { omitidos: Partial<Record<Caso, MotivoOmision>>; queda: SituacionHoy }> = {
  in_house: {
    omitidos: { enOt: 'en_ot', inHouse: 'ya_excluido', correo: 'ya_excluido', sinOrg: 'sin_datos', recogido: 'no_pendiente' },
    queda: 'in_house',
  },
  por_correo: {
    omitidos: { enOt: 'en_ot', inHouse: 'ya_excluido', correo: 'ya_excluido', fuera: 'ya_excluido', sinOrg: 'sin_datos', recogido: 'no_pendiente' },
    queda: 'por_correo',
  },
  volver_a_pendientes: {
    omitidos: {
      porEnviar: 'sin_exclusion', enOt: 'en_ot', fuera: 'organismo_fuera_de_ruta', sinProv: 'sin_exclusion', sinOrg: 'sin_exclusion',
      recogido: 'no_pendiente',
    },
    queda: 'por_enviar',
  },
};

describe('Épica #15021 — omisionDeAccion (pura): sin documento del pool → `no_pendiente`', () => {
  it.each(['in_house', 'por_correo', 'volver_a_pendientes'] as const)('%s', (accion) => {
    expect(omisionDeAccion(accion, undefined)).toBe('no_pendiente');
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 — acciones en lote: la matriz de §3.7', () => {
  it.each(Object.keys(MATRIZ) as AccionDocumentosRecogida[])('%s: aplica lo que puede y omite lo demás con su motivo, en el orden pedido', async (accion) => {
    await conMundo(async (m) => {
      const t = await escenario(m);
      const { omitidos, queda } = MATRIZ[accion];
      const r = await aplicar(m, accion, ORDEN.map((k) => lt(t[k])), 'Motivo del lote');
      const aplicables = ORDEN.filter((k) => !omitidos[k]);
      expect(r).toEqual({
        aplicados: aplicables.length,
        omitidos: ORDEN.flatMap((k) => (omitidos[k] ? [{ ...lt(t[k]), motivo: omitidos[k] }] : [])),
      });
      for (const k of aplicables) expect([k, await situacion(lt(t[k]))]).toEqual([k, queda]);
      // Lo omitido no cambió de situación.
      expect(await situacion(lt(t.enOt))).toBe('en_ot');
    });
  });

  it('«Lo gestiona el cliente» pasa el documento a `gestion_cliente` sin acta al organismo; «Volver a pendientes» lo devuelve a `generado` con acta, revierte la exclusión y deja la traza', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const ih = await tramite(m);
      const pc = await tramite(m);
      await aplicar(m, 'in_house', [lt(ih)], 'Lo trae el cliente');
      await aplicar(m, 'por_correo', [lt(pc)], 'Llega por correo');
      expect(await huella(m, ih)).toEqual({ estado: 'gestion_cliente', acta: false, motivo: 'Lo trae el cliente', vivas: 'in_house', revertidas: null, eventos: 'exclusion_creada' });
      expect(await huella(m, pc)).toEqual({ estado: 'generado', acta: true, motivo: null, vivas: 'por_correo', revertidas: null, eventos: 'exclusion_creada' });

      expect(await aplicar(m, 'volver_a_pendientes', [lt(ih), lt(pc)])).toEqual({ aplicados: 2, omitidos: [] });
      expect(await huella(m, ih)).toEqual({ estado: 'generado', acta: true, motivo: null, vivas: null, revertidas: 'in_house', eventos: 'exclusion_creada,exclusion_revertida' });
      expect(await huella(m, pc)).toEqual({ estado: 'generado', acta: true, motivo: null, vivas: null, revertidas: 'por_correo', eventos: 'exclusion_creada,exclusion_revertida' });
      const [rev] = await m.tx`SELECT e.revertida_por_id FROM flito_logistica_recogida_exclusiones e JOIN flito_logistica_documentos d ON d.id = e.documento_id
        WHERE d.tramite_id = ${ih}`;
      expect(rev!.revertida_por_id).toBe(m.operador);
      // Se puede volver a marcar: la exclusión viva es una sola por documento.
      expect(await aplicar(m, 'por_correo', [lt(ih)], 'Ahora por correo')).toEqual({ aplicados: 1, omitidos: [] });
    });
  });

  it.each(['in_house', 'por_correo'] as const)('%s sin motivo → 400 `MOTIVO_REQUERIDO`, sin tocar nada', async (accion) => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const antes = await conteos(m);
      for (const motivo of [undefined, '   ']) {
        const e = await rechazo(aplicar(m, accion, [lt(t)], motivo));
        expect([e.status, e.codigo]).toEqual([400, 'MOTIVO_REQUERIDO']);
      }
      expect(await conteos(m)).toEqual(antes);
    });
  });

  it('AC4: marcar la LT como in-house deja su placa esperada (se materializa en el mismo toque)', async () => {
    await conMundo(async (m) => {
      // ADR-0063 B1b: la placa es hermana porque es de `D` (por defecto en el catálogo), no por el tipo de trámite.
      await parametros(m);
      await placaPorDefecto(m);
      const t = await tramite(m);
      expect(await aplicar(m, 'in_house', [lt(t)], 'Lo trae el cliente')).toEqual({ aplicados: 1, omitidos: [] });
      const pool = await clasificarLlaves(db, [lt(t), placa(t)]);
      expect(pool.get(`${t}|licencia_transito`)?.situacion).toBe('in_house');
      expect(pool.get(`${t}|placa`)).toMatchObject({ situacion: 'por_enviar', documentoEstado: 'generado' });
      expect(pool.get(`${t}|placa`)?.documentoId).not.toBeNull();
    });
  });

  it('in-house sobre una clave activa NO por defecto sin fila → omitida `no_pendiente` y no se materializa nada', async () => {
    // ADR-0063 §Reglas 2: el lote no clasifica «solicitadas» (eso es solo del envío).
    await conMundo(async (m) => {
      await parametros(m);
      const extra = await claveNoPorDefecto(m);
      const t = await tramite(m);
      const llave: LlaveDocumento = { tramiteId: t, tipoDocumento: extra };
      const r = await aplicar(m, 'in_house', [lt(t), llave], 'Lo trae el cliente');
      expect(r).toEqual({ aplicados: 1, omitidos: [{ ...llave, motivo: 'no_pendiente' }] });
      expect(await filasDe(m, t, extra)).toBe(0);
    });
  });

  it('«Volver a pendientes» deshace un in-house de hace más de 30 días: la clasificación del lote no usa la ventana de «Hoy»', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      await aplicar(m, 'in_house', [lt(t)], 'Lo trae el cliente');
      await m.tx`UPDATE flito_logistica_recogida_exclusiones e SET creado_en = now() - interval '45 days'
        FROM flito_logistica_documentos d WHERE d.id = e.documento_id AND d.tramite_id = ${t}`;
      expect(await aplicar(m, 'volver_a_pendientes', [lt(t)])).toEqual({ aplicados: 1, omitidos: [] });
      expect(await situacion(lt(t))).toBe('por_enviar');
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15055 (ADR-0063 §Reglas 2) — recepción por correo: las «solicitadas» no cuentan fuera del envío', () => {
  it('una clave activa NO por defecto sin fila → 409 `DOCUMENTO_NO_PENDIENTE` con esa llave, y no se materializa nada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const extra = await claveNoPorDefecto(m);
      const t = await tramite(m);
      const llave: LlaveDocumento = { tramiteId: t, tipoDocumento: extra };
      const e = await rechazo(recibirPorCorreo(
        { transportadora: 'Servientrega', guia: `G-${sello()}`, porCompania: [{ companiaId: m.ciaA, costo: 9000, documentos: [lt(t), llave] }] } as never,
        ctxDe(m),
      ));
      expect([e.status, e.codigo, e.extra]).toEqual([409, 'DOCUMENTO_NO_PENDIENTE', { documentos: [llave] }]);
      expect(await filasDe(m, t, extra)).toBe(0);
      expect(await filasDe(m, t, 'licencia_transito')).toBe(0);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 — decisión A (RN-08): `gestion_cliente` no es origen ni destino de la reversa', () => {
  it('hacia `gestion_cliente` o desde él → 409 `REVERSA_GESTION_CLIENTE` que remite a «Volver a pendientes», sin tocar nada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t1 = await tramite(m);
      const t2 = await tramite(m);
      const recogido = await documento(m, t1, { estado: 'recogido' });
      await aplicar(m, 'in_house', [lt(t2)], 'Lo trae el cliente');
      const enCliente = (await m.tx`SELECT id FROM flito_logistica_documentos WHERE tramite_id = ${t2} AND tipo = 'licencia_transito'`)[0]!.id as string;
      const antes = await conteos(m);

      const hacia = await rechazo(reversar(recogido, EstadoDocumentoLogistica.GESTION_CLIENTE, 'Prueba', ctxDe(m)));
      const desde = await rechazo(reversar(enCliente, EstadoDocumentoLogistica.GENERADO, 'Prueba', ctxDe(m)));
      expect([hacia.status, hacia.codigo, desde.status, desde.codigo]).toEqual([409, 'REVERSA_GESTION_CLIENTE', 409, 'REVERSA_GESTION_CLIENTE']);
      expect(desde.message).toContain('Volver a pendientes');
      expect(await conteos(m)).toEqual(antes);
      const estados = await m.tx`SELECT id, estado FROM flito_logistica_documentos WHERE id IN (${recogido}, ${enCliente})`;
      expect(Object.fromEntries(estados.map((d) => [d.id, d.estado]))).toEqual({ [recogido]: 'recogido', [enCliente]: 'gestion_cliente' });
    });
  });
});
