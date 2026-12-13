// Épica #15021 (ADR-0062 a.1–a.2; diseño §3.4, §3.5 y §3.8) — «Hoy» contra PostgreSQL de verdad, dentro de una
// transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL): situaciones y su orden, días hábiles con festivos y alerta
// [D6] [SIN-PROVEEDOR], tope de lectura, devolución sin reiniciar el contador, tarjetas de recogida, la ventana de 30 días
// de «Lo gestiona el cliente» y el alcance del proveedor.
//
// Las cifras de «Hoy» se calculan sobre TODO el pool de la base (la local es compartida): se afirman como deltas.
import { describe, it, expect, vi } from 'vitest';
import type { DocumentoHoyDto, FiltrosHoyCuerpo, HoyRecogidaDto, LlaveDocumento } from '@operaciones/shared-types';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);

const { HAY_BASE, OPERACIONES, compania, conMundo, ctxDe, lt, organismo, parametros, placa, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { MAX_POOL_HOY, poolHoy } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js');
const { devolverDocumentos } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.devolucion.js');
const { aplicarAccionDocumentos } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.acciones.js');

const DIA = 86_400_000;

const enviar = (m: MundoRecogida, documentos: LlaveDocumento[], org = m.orgRuta) => enviarRecogida(
  { documentos, asignaciones: [{ organismoCodigo: org, proveedorLogisticaId: m.A, mensajeroId: m.mensajeroA }] }, ctxDe(m));
const marcar = (m: MundoRecogida, accion: 'in_house' | 'por_correo', documentos: LlaveDocumento[]) =>
  aplicarAccionDocumentos({ accion, documentos, motivo: accion === 'in_house' ? 'Lo trae el cliente' : 'Llega por correo' }, ctxDe(m));
const doc = (h: HoyRecogidaDto, l: LlaveDocumento): DocumentoHoyDto | undefined =>
  h.documentos.find((d) => d.tramiteId === l.tramiteId && d.tipoDocumento === l.tipoDocumento);

describe.skipIf(!HAY_BASE)('Épica #15021 — «Hoy»: situaciones (§3.5)', () => {
  it('cada documento cae en su situación y, si aplican varias, gana la primera del orden de §3.5', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const otroOrg = await organismo(m.tx, true);
      const porEnviar = await tramite(m);
      const fuera = await tramite(m, { org: m.orgFuera });
      const sinOrg = await tramite(m, { org: null });
      const sinProv = await tramite(m, { cia: m.ciaSinProveedor });
      const sinProvFuera = await tramite(m, { cia: m.ciaSinProveedor, org: m.orgFuera });
      const sinOrgNiProv = await tramite(m, { cia: m.ciaSinProveedor, org: null });
      const correo = await tramite(m);
      const inHouseFuera = await tramite(m, { org: m.orgFuera });
      const enOt = await tramite(m, { org: otroOrg });
      await marcar(m, 'por_correo', [lt(correo)]);
      await marcar(m, 'in_house', [lt(inHouseFuera)]);
      const envio = await enviar(m, [lt(enOt)], otroOrg);
      // La OT manda sobre «fuera de ruta»: sacar el organismo de la ruta después del envío no la saca de la OT.
      await m.tx`UPDATE organismos_transito_config SET logistica_en_ruta = false WHERE codigo = ${otroOrg}`;

      const hoy = await poolHoy({ companiaIds: [m.ciaA, m.ciaSinProveedor] });
      const sit = (t: string) => { const d = doc(hoy, lt(t)); return d ? [d.situacion, d.bloqueo ?? null] : null; };
      expect({
        porEnviar: sit(porEnviar), fuera: sit(fuera), sinOrg: sit(sinOrg), sinProv: sit(sinProv), sinProvFuera: sit(sinProvFuera),
        sinOrgNiProv: sit(sinOrgNiProv), correo: sit(correo), inHouseFuera: sit(inHouseFuera), enOt: sit(enOt),
      }).toEqual({
        porEnviar: ['por_enviar', null], fuera: ['por_correo', null], sinOrg: ['bloqueado', 'sin_organismo'],
        // [SIN-PROVEEDOR]: sin proveedor gana a «fuera de ruta»; sin organismo gana a sin proveedor.
        sinProv: ['bloqueado', 'sin_proveedor'], sinProvFuera: ['bloqueado', 'sin_proveedor'], sinOrgNiProv: ['bloqueado', 'sin_organismo'],
        correo: ['por_correo', null], inHouseFuera: ['in_house', null], enOt: ['en_ot', null],
      });

      // DTO: la exclusión con su autor; el «por correo» derivado no tiene exclusión; la OT sin los campos internos.
      expect(doc(hoy, lt(correo))!.exclusion).toMatchObject({ tipo: 'por_correo', motivo: 'Llega por correo', creadaPorNombre: 'Operadora' });
      expect(doc(hoy, lt(fuera))!.exclusion).toBeUndefined();
      const ot = doc(hoy, lt(enOt))!.ot!;
      expect(ot).toMatchObject({ id: envio.ots[0]!.id, recogidaId: envio.recogidaId, recogidaNumero: envio.numero, estado: 'enviada', mensajeroNombre: 'Mensajero A' });
      expect(Object.keys(ot).sort()).toEqual(['enviadaEn', 'estado', 'id', 'mensajeroNombre', 'recogidaId', 'recogidaNumero']);
      // PII (regla 14): ni propietario ni cédula en la fila.
      expect(Object.keys(doc(hoy, lt(porEnviar))!).some((k) => /propietario|cedula|documentoIdentidad/i.test(k))).toBe(false);
    });
  });

  it('al proveedor, solo lo de su proveedor; el autor de una exclusión que no es de su proveedor le llega vacío', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const deA = await tramite(m);
      const deB = await tramite(m, { cia: m.ciaB });
      const correoA = await tramite(m);
      await marcar(m, 'por_correo', [lt(correoA)]);
      const h = await poolHoy({}, { enlace: 'proveedor', proveedorId: m.A });
      expect(doc(h, lt(deA))?.situacion).toBe('por_enviar');
      expect(doc(h, lt(deB))).toBeUndefined();
      expect(doc(h, lt(correoA))?.exclusion?.creadaPorNombre).toBe('');
    });
  });

  it('al proveedor, el mensajero de una OT de otro proveedor le llega vacío, en el documento y en la faceta de OTs (ADR-0039 §7.2)', async () => {
    await conMundo(async (m) => {
      await parametros(m, { tipos: ['Traspaso'] });
      const t = await tramite(m, { cia: m.ciaB });
      const par = (proveedorLogisticaId: string, mensajeroId: number) => [{ organismoCodigo: m.orgRuta, proveedorLogisticaId, mensajeroId }];
      // La LT sale con B. La compañía pasa a A en Parametrización y la placa sale con A: el trámite entra al alcance de A
      // con la LT todavía en la OT de B.
      await enviarRecogida({ documentos: [lt(t)], asignaciones: par(m.B, m.mensajeroB) }, ctxDe(m));
      await m.tx`UPDATE clients SET flito_proveedor_logistica_id = ${m.A} WHERE id = ${m.ciaB}`;
      await enviarRecogida({ documentos: [placa(t)], asignaciones: par(m.A, m.mensajeroA) }, ctxDe(m));
      const deA = await poolHoy({}, { enlace: 'proveedor', proveedorId: m.A });
      const otDeB = doc(deA, lt(t))?.ot;
      expect([otDeB?.mensajeroNombre, doc(deA, placa(t))?.ot?.mensajeroNombre]).toEqual(['', 'Mensajero A']);
      expect(deA.facetas.ots.find((o) => o.id === otDeB?.id)?.mensajeroNombre).toBe('');
      // Operaciones ve el nombre.
      expect(doc(await poolHoy({}), lt(t))?.ot?.mensajeroNombre).toBe('Mensajero B');
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 — «Hoy»: días hábiles y alerta (D4, D6)', () => {
  it('cuenta días hábiles desde la entrada con los festivos de Operaciones; alerta desde 3, sin «por correo» ni in-house y con los bloqueados', async () => {
    await conMundo(async (m) => {
      await parametros(m, { dias: 3 });
      await m.tx`DELETE FROM flito_logistica_festivos WHERE fecha BETWEEN '2026-12-01' AND '2026-12-31'`;
      const ahora = new Date('2026-12-10T17:00:00Z'); // jueves, 12:00 en Bogotá
      const aprobado = new Date('2026-12-07T15:00:00Z'); // lunes, 10:00 en Bogotá
      const porEnviar = await tramite(m, { aprobado });
      const fuera = await tramite(m, { aprobado, org: m.orgFuera });
      const bloqueado = await tramite(m, { aprobado, cia: m.ciaSinProveedor });
      const inHouse = await tramite(m, { aprobado });
      const reciente = await tramite(m, { aprobado: new Date('2026-12-09T15:00:00Z') });
      await marcar(m, 'in_house', [lt(inHouse)]);
      const leer = (f: FiltrosHoyCuerpo = {}) => poolHoy({ companiaIds: [m.ciaA, m.ciaSinProveedor], ...f }, OPERACIONES, { ahora });
      const diasYAlerta = (h: HoyRecogidaDto, t: string) => { const d = doc(h, lt(t))!; return [d.dias, d.alerta]; };

      const h = await leer();
      expect([h.hoy, h.esDiaHabil]).toEqual(['2026-12-10', true]);
      expect([porEnviar, fuera, bloqueado, inHouse, reciente].map((t) => diasYAlerta(h, t)))
        .toEqual([[3, true], [3, false], [3, true], [3, false], [1, false]]);
      expect((await leer({ conAlerta: true })).documentos.map((d) => d.tramiteId).sort()).toEqual([porEnviar, bloqueado].sort());

      // Un festivo marcado corrige los contadores en la siguiente lectura: nada se guarda derivado.
      await m.tx`INSERT INTO flito_logistica_festivos (fecha, nombre, creado_por_id) VALUES ('2026-12-08', 'Inmaculada Concepción', ${m.operador})`;
      const conFestivo = await leer();
      expect([porEnviar, bloqueado].map((t) => diasYAlerta(conFestivo, t))).toEqual([[2, false], [2, false]]);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 — «Hoy»: tope, devolución, recogidas del día y ventana de in-house', () => {
  it(`con más de ${MAX_POOL_HOY} documentos se trunca: \`truncado\`, el total real y los de más días primero`, async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const cia = await compania(m.tx, m.A);
      const s = sello().slice(-4);
      await m.tx`WITH v AS (
          INSERT INTO vehicles (plate)
          SELECT 'G' || lpad(g::text, 5, '0') || ${s}::text FROM generate_series(1, ${MAX_POOL_HOY + 1}::int) g
          RETURNING id
        )
        INSERT INTO flito_tramites (id_flit, sincronizado_en, vehiculo_id, compania_id, compania_nit, organismo_codigo, flit_estado, tipo_tramite, fecha_aprobacion)
        SELECT 'G' || ${s}::text || '-' || v.id, now(), v.id, ${cia}, '900', ${m.orgRuta}, 'Aprobado', 'Traspaso', now() FROM v`;
      const viejo = await tramite(m, { cia, aprobado: new Date(Date.now() - 10 * DIA) });
      const h = await poolHoy({ companiaIds: [cia] });
      expect([h.truncado, h.total, h.documentos.length]).toEqual([true, MAX_POOL_HOY + 2, MAX_POOL_HOY]);
      expect(h.documentos[0]!.tramiteId).toBe(viejo);
    });
  });

  it('lo devuelto vuelve por enviar con su mismo contador; cifras, OT y tarjetas (también la anulada) se mueven con él', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m, { aprobado: new Date(Date.now() - 6 * DIA) });
      const filtro = { companiaIds: [m.ciaA] };
      const antes = await poolHoy(filtro);
      const dias = doc(antes, lt(t))!.dias;

      const envio = await enviar(m, [lt(t)]);
      const enOt = await poolHoy(filtro);
      expect(doc(enOt, lt(t))!.situacion).toBe('en_ot');
      const delta = (a: HoyRecogidaDto, b: HoyRecogidaDto) => ({
        porEnviar: b.cifras.porEnviar - a.cifras.porEnviar, enOt: b.cifras.enOt - a.cifras.enOt,
        otsAbiertas: b.cifras.otsAbiertas - a.cifras.otsAbiertas, recogidasHoy: b.cifras.recogidasHoy - a.cifras.recogidasHoy,
      });
      expect(delta(antes, enOt)).toEqual({ porEnviar: -1, enOt: 1, otsAbiertas: 1, recogidasHoy: 1 });
      expect(enOt.recogidas.find((r) => r.id === envio.recogidaId))
        .toMatchObject({ numero: envio.numero, estado: 'enviada', documentos: 1, devueltos: 0, ots: 1 });

      expect(await devolverDocumentos({ documentos: [lt(t)], motivo: 'No alcanzó' }, ctxDe(m)))
        .toEqual({ devueltos: 1, otsLiberadas: [envio.ots[0]!.id], recogidasAnuladas: [envio.recogidaId] });
      const despues = await poolHoy(filtro);
      expect(doc(despues, lt(t))).toMatchObject({ situacion: 'por_enviar', dias });
      expect(delta(enOt, despues)).toEqual({ porEnviar: 1, enOt: -1, otsAbiertas: -1, recogidasHoy: -1 });
      // La anulada sigue en las tarjetas de hoy con su número; su OT, liberada hoy, en las OT de «Hoy».
      expect(despues.recogidas.find((r) => r.id === envio.recogidaId))
        .toMatchObject({ numero: envio.numero, estado: 'anulada', documentos: 0, devueltos: 1, ots: 1 });
      expect(despues.ots.find((o) => o.id === envio.ots[0]!.id)).toMatchObject({ estado: 'liberada', alerta: false });
    });
  });

  it('un in-house de hace más de 30 días no sale sin filtro, y sí con `situaciones: [in_house]`', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const viejo = await tramite(m);
      const reciente = await tramite(m);
      await marcar(m, 'in_house', [lt(viejo), lt(reciente)]);
      await m.tx`UPDATE flito_logistica_recogida_exclusiones e SET creado_en = now() - interval '31 days'
        FROM flito_logistica_documentos d WHERE d.id = e.documento_id AND d.tramite_id = ${viejo}`;
      const sinFiltro = await poolHoy({ companiaIds: [m.ciaA] });
      expect(doc(sinFiltro, lt(viejo))).toBeUndefined();
      expect(doc(sinFiltro, lt(reciente))?.situacion).toBe('in_house');
      const conFiltro = await poolHoy({ companiaIds: [m.ciaA], situaciones: ['in_house'] });
      expect([viejo, reciente].map((t) => doc(conFiltro, lt(t))?.situacion)).toEqual(['in_house', 'in_house']);
    });
  });
});
