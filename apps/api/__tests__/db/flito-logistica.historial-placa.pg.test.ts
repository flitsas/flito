// Épica #15021, bloque 5 (delta §5) — `buscarHistorialPlaca` contra PostgreSQL de verdad, dentro de una transacción con
// ROLLBACK (se SALTA sin TEST_DATABASE_URL):
//   · coincidencia: la placa guardada con minúsculas, guion o espacios se encuentra con la normalizada; también la de moto;
//   · universo: solo compañías gestionadas por FLITO; un trámite que ya no está «aprobado» entra si tiene documentos;
//   · orden `COALESCE(fecha_aprobacion, created_at) DESC` y `truncado` en 20;
//   · alcance: el proveedor no encuentra la placa de otro;
//   · `actas` y `viajes` en `null` sin su función;
//   · minimización: las claves EXACTAS del DTO (sin propietario, NIT ni VIN), viajes sin costo;
//   · destino y ubicación en sus casos; días en el organismo con la cuenta del pool y en FLIT con la de N2.
// Datos sintéticos: placas de la serie `ZZ`.
import { describe, it, expect, vi } from 'vitest';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);

const { HAY_BASE, OPERACIONES, compania, conMundo, documento, parametros, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { db } = await import('../../src/db/client.js');
const { buscarHistorialPlaca } = await import('../../src/modules/flito-logistica/flito-logistica-historial.service.js');
const { leerDocumentosEnFlit } = await import('../../src/modules/flito-logistica/flito-logistica-flit.service.js');
const { relojBogota } = await import('../../src/shared/utils/reloj-bogota.js');

const TODO = { actas: true, viajes: true };
const deProveedor = (proveedorId: string) => ({ enlace: 'proveedor' as const, proveedorId });
/** Una placa sintética de la serie ZZ: dos letras y cuatro dígitos. */
const placaZZ = (): string => `ZZ${sello().slice(-4)}`;
const DIA_MS = 86_400_000;

async function conPlaca(m: MundoRecogida, tramiteId: string, plate: string): Promise<void> {
  await m.tx`UPDATE vehicles SET plate = ${plate} WHERE id = (SELECT vehiculo_id FROM flito_tramites WHERE id = ${tramiteId})`;
}

async function exclusion(m: MundoRecogida, documentoId: string, tipo: 'in_house' | 'por_correo'): Promise<void> {
  await m.tx`INSERT INTO flito_logistica_recogida_exclusiones (documento_id, tipo, motivo, creado_por_id)
    VALUES (${documentoId}, ${tipo}, 'Motivo de prueba', ${m.operador})`;
}

/** Un tramo con su línea para el documento (sin precio: `legado`). */
async function tramo(
  m: MundoRecogida, documentoId: string, companiaId: number, ruta: { origen: 'organismo' | 'flit'; destino: 'flit' | 'cliente' }, estado = 'en_ruta',
): Promise<string> {
  const [t] = await m.tx`INSERT INTO flito_logistica_traslados (compania_id, destino, origen, estado, medio, mensajero_id)
    VALUES (${companiaId}, ${ruta.destino}, ${ruta.origen}, ${estado}, 'mensajero', ${m.mensajeroA}) RETURNING id`;
  const [motivo] = ruta.destino === 'flit' ? await m.tx`SELECT id FROM flito_logistica_motivos_llegada LIMIT 1` : [null];
  await m.tx`INSERT INTO flito_logistica_traslado_lts (traslado_id, destino, documento_id, estado, concepto_precio, motivo_llegada_id)
    VALUES (${t!.id}, ${ruta.destino}, ${documentoId}, ${estado}, 'legado', ${motivo?.id ?? null})`;
  return t!.id as string;
}

const CLAVES_TRAMITE = ['actas', 'aprobadoEn', 'compania', 'documentos', 'estadoSimple', 'idFlit', 'proveedor', 'tipoTramite',
  'tramiteId', 'ultimoMovimientoEn', 'viajes', 'vigencia'];
const CLAVES_DOCUMENTO = ['alerta', 'desde', 'destino', 'dias', 'documentoId', 'nombreDocumento', 'tipoDocumento', 'ubicacion']; // + nombreDocumento: Épica #15055 (ADR-0063)
const CLAVES_VIAJE = ['companiaNombre', 'destino', 'estado', 'fecha', 'guia', 'medio', 'organismoNombre', 'origen', 'transportadora', 'trasladoId'];
const CLAVES_ACTA = ['creadoEn', 'entregadoEn', 'estado', 'estadoLabel', 'id', 'punto', 'trasladoId'];

describe.skipIf(!HAY_BASE)('Épica #15021, bloque 5 — historial por placa: búsqueda [§5.2]', () => {
  it('normaliza: la placa guardada con minúsculas, guion y espacios se encuentra; la de moto también', async () => {
    await conMundo(async (m) => {
      const p = placaZZ();
      const t = await tramite(m);
      await conPlaca(m, t, `${p.slice(0, 3).toLowerCase()}-${p.slice(3, 5)} ${p.slice(5)}`);
      const r = await buscarHistorialPlaca(p, OPERACIONES, TODO);
      expect(r.placa).toBe(p);
      expect(r.tramites.map((x) => x.tramiteId)).toEqual([t]);

      const moto = `ZZ${sello().slice(-3)}D`;
      const tm = await tramite(m);
      await conPlaca(m, tm, moto);
      expect((await buscarHistorialPlaca(moto, OPERACIONES, TODO)).tramites.map((x) => x.tramiteId)).toEqual([tm]);
    });
  });

  it('orden por aprobación (o creación) descendente y `truncado` con más de 20', async () => {
    await conMundo(async (m) => {
      const p = placaZZ();
      const base = Date.now();
      const ids: string[] = [];
      for (let i = 0; i < 21; i++) {
        // El 5.º no trae fecha de aprobación: entra por su `created_at`, en el mismo orden.
        const t = i === 5
          ? await tramite(m, { aprobado: null, creado: new Date(base - i * DIA_MS) })
          : await tramite(m, { aprobado: new Date(base - i * DIA_MS) });
        await conPlaca(m, t, p);
        ids.push(t);
      }
      const r = await buscarHistorialPlaca(p, OPERACIONES, TODO);
      expect(r.truncado).toBe(true);
      expect(r.tramites.map((x) => x.tramiteId)).toEqual(ids.slice(0, 20));

      // Con 20 exactos, sin truncar.
      await m.tx`UPDATE vehicles SET plate = 'ZZ0000X' WHERE id = (SELECT vehiculo_id FROM flito_tramites WHERE id = ${ids[20]!})`;
      const r20 = await buscarHistorialPlaca(p, OPERACIONES, TODO);
      expect([r20.tramites.length, r20.truncado]).toEqual([20, false]);
    });
  });

  it('el tope y `truncado` cuentan solo lo del alcance: 21 trámites de B con la placa → A no ve nada y sin truncar', async () => {
    await conMundo(async (m) => {
      const p = placaZZ();
      for (let i = 0; i < 21; i++) {
        const t = await tramite(m, { cia: m.ciaB });
        await documento(m, t, { estado: 'en_flit', proveedor: m.B });
        await conPlaca(m, t, p);
      }
      expect((await buscarHistorialPlaca(p, deProveedor(m.B), TODO)).truncado).toBe(true); // precondición: B sí los ve
      expect(await buscarHistorialPlaca(p, deProveedor(m.A), TODO)).toEqual({ placa: p, tramites: [], truncado: false });
    });
  });

  it('universo: fuera la compañía autogestionada; un trámite que ya no está «aprobado» entra solo si tiene documentos', async () => {
    await conMundo(async (m) => {
      const p = placaZZ();
      const autogestionada = await compania(m.tx, m.A, { autogestionable: true });
      const tAuto = await tramite(m, { cia: autogestionada });
      const tCerradoConDoc = await tramite(m, { flitEstado: 'Cerrado' });
      await documento(m, tCerradoConDoc, { estado: 'entregado', proveedor: m.A });
      const tCerradoSinDoc = await tramite(m, { flitEstado: 'Cerrado' });
      for (const t of [tAuto, tCerradoConDoc, tCerradoSinDoc]) await conPlaca(m, t, p);
      const r = await buscarHistorialPlaca(p, OPERACIONES, TODO);
      expect(r.tramites.map((x) => x.tramiteId)).toEqual([tCerradoConDoc]);
      expect(r.tramites[0]!.documentos[0]).toMatchObject({ ubicacion: 'entregado' });
    });
  });

  it('alcance: el proveedor no encuentra la placa de otro; el dueño sí, y sin el nombre de su propio proveedor', async () => {
    await conMundo(async (m) => {
      const p = placaZZ();
      const t = await tramite(m, { cia: m.ciaB });
      await documento(m, t, { estado: 'en_flit', proveedor: m.B });
      await conPlaca(m, t, p);
      expect((await buscarHistorialPlaca(p, deProveedor(m.A), TODO)).tramites).toEqual([]);
      const deB = await buscarHistorialPlaca(p, deProveedor(m.B), TODO);
      expect(deB.tramites.map((x) => x.tramiteId)).toEqual([t]);
      expect(deB.tramites[0]!.proveedor).toBeNull();
      const op = await buscarHistorialPlaca(p, OPERACIONES, TODO);
      expect(op.tramites[0]!.proveedor).toEqual({ id: m.B, nombre: expect.stringMatching(/^Recogida B /) });
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021, bloque 5 — historial por placa: DTO [§5.1]', () => {
  it('claves exactas (sin propietario, NIT ni VIN; viaje sin costo); `actas` y `viajes` en null sin su función', async () => {
    await conMundo(async (m) => {
      const p = placaZZ();
      const t = await tramite(m);
      const lt = await documento(m, t, { estado: 'despachado', proveedor: m.A });
      const trasladoId = await tramo(m, lt, m.ciaA, { origen: 'organismo', destino: 'cliente' });
      const [acta] = await m.tx`INSERT INTO flito_logistica_actas (compania_id, estado, punto, traslado_id, proveedor_logistica_id)
        VALUES (${m.ciaA}, 'despachada', 'cliente', ${trasladoId}, ${m.A}) RETURNING id`;
      await m.tx`INSERT INTO flito_logistica_acta_lineas (acta_id, documento_id, punto, compania_id) VALUES (${acta!.id}, ${lt}, 'cliente', ${m.ciaA})`;
      await m.tx`UPDATE flito_tramites SET compania_nit = '900123456' WHERE id = ${t}`;
      await conPlaca(m, t, p);

      const r = await buscarHistorialPlaca(p, OPERACIONES, TODO);
      expect(Object.keys(r).sort()).toEqual(['placa', 'tramites', 'truncado']);
      const x = r.tramites[0]!;
      expect(Object.keys(x).sort()).toEqual(CLAVES_TRAMITE);
      expect(Object.keys(x.compania!).sort()).toEqual(['id', 'nombre']);
      for (const d of x.documentos) expect(Object.keys(d).sort()).toEqual(CLAVES_DOCUMENTO);
      expect(x.viajes).toHaveLength(1);
      expect(Object.keys(x.viajes![0]!).sort()).toEqual(CLAVES_VIAJE);
      expect(x.viajes![0]).toMatchObject({
        trasladoId, origen: 'organismo', destino: 'cliente', medio: 'mensajero', estado: 'en_ruta',
        organismoNombre: expect.stringMatching(/^Organismo Z/), companiaNombre: expect.stringMatching(/^Cia recogida /),
      });
      expect(x.actas).toHaveLength(1);
      expect(Object.keys(x.actas![0]!).sort()).toEqual(CLAVES_ACTA);
      expect(x.actas![0]).toMatchObject({ id: acta!.id, punto: 'cliente', estado: 'despachada', trasladoId });
      expect(JSON.stringify(r)).not.toMatch(/900123456|propietario|vin|nit|costo|precio/i);

      const sin = await buscarHistorialPlaca(p, OPERACIONES, { actas: false, viajes: false });
      expect([sin.tramites[0]!.actas, sin.tramites[0]!.viajes]).toEqual([null, null]);
      const soloViajes = await buscarHistorialPlaca(p, OPERACIONES, { actas: false, viajes: true });
      expect(soloViajes.tramites[0]!.actas).toBeNull();
      expect(soloViajes.tramites[0]!.viajes).toHaveLength(1);
    });
  });

  it('la fila de la tabla: `estadoSimple`, vigencia, tipo, aprobación y último movimiento', async () => {
    await conMundo(async (m) => {
      const p = placaZZ();
      const aprobado = new Date(Date.now() - 2 * DIA_MS);
      const t = await tramite(m, { aprobado, tipoTramite: 'Traspaso' });
      const lt = await documento(m, t, { estado: 'entregado', proveedor: m.A });
      await m.tx`INSERT INTO flito_logistica_documento_eventos (documento_id, estado_anterior, estado_nuevo, actor_id, origen, tipo)
        VALUES (${lt}, 'despachado', 'entregado', ${m.operador}, 'usuario', 'entrega')`;
      const [ev] = await m.tx`SELECT max(created_at) AS en FROM flito_logistica_documento_eventos WHERE documento_id = ${lt}`;
      await conPlaca(m, t, p);
      const x = (await buscarHistorialPlaca(p, OPERACIONES, TODO)).tramites[0]!;
      expect(x).toMatchObject({
        tramiteId: t, tipoTramite: 'Traspaso', vigencia: 'vigente', estadoSimple: 'entregada',
        aprobadoEn: aprobado.toISOString(), ultimoMovimientoEn: new Date(ev!.en as string).toISOString(),
        compania: { id: m.ciaA, nombre: expect.stringMatching(/^Cia recogida /) },
      });
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021, bloque 5 — historial por placa: destino, ubicación y días [§5.2]', () => {
  it('en el organismo (sin materializar), in-house, por correo, en FLIT, en camino y entregado al cliente', async () => {
    await conMundo(async (m) => {
      await parametros(m, { dias: 3 });
      const p = placaZZ();
      const hoy = relojBogota(new Date()).dia;

      // 1. Pendiente en el organismo: la licencia esperada (`D`), sin materializar. Defecto de A: FLIT. Desde B1b
      //    (ADR-0063 §Reglas 5) el Traspaso ya no trae placa por tipo de trámite.
      const tOrg = await tramite(m, { tipoTramite: 'Traspaso' });
      // 2. «Lo gestiona el cliente».
      const tIn = await tramite(m, { tipoTramite: 'Matrícula' });
      const dIn = await documento(m, tIn, { estado: 'gestion_cliente', proveedor: m.A });
      await exclusion(m, dIn, 'in_house');
      // 3. «Llega por correo»: sigue en el organismo.
      const tCo = await tramite(m, { tipoTramite: 'Matrícula' });
      await exclusion(m, await documento(m, tCo, { proveedor: m.A }), 'por_correo');
      // 4. En FLIT (sin línea viva): los días de N2.
      const tFl = await tramite(m, { tipoTramite: 'Matrícula' });
      const dFl = await documento(m, tFl, { estado: 'en_flit', proveedor: m.A });
      // 5. En camino al cliente por un tramo organismo → cliente (aunque el defecto de la compañía sea FLIT).
      const tCam = await tramite(m, { tipoTramite: 'Matrícula' });
      const dCam = await documento(m, tCam, { estado: 'despachado', proveedor: m.A });
      await tramo(m, dCam, m.ciaA, { origen: 'organismo', destino: 'cliente' });
      // 6. Entregado, sin tramo, en una compañía con destino por defecto «cliente».
      const ciaCliente = await compania(m.tx, m.A);
      await m.tx`UPDATE clients SET logistica_destino = 'cliente' WHERE id = ${ciaCliente}`;
      const tEnt = await tramite(m, { cia: ciaCliente, tipoTramite: 'Matrícula' });
      await documento(m, tEnt, { estado: 'entregado', proveedor: m.A });
      for (const t of [tOrg, tIn, tCo, tFl, tCam, tEnt]) await conPlaca(m, t, p);

      const r = await buscarHistorialPlaca(p, OPERACIONES, TODO);
      const de = (t: string) => r.tramites.find((x) => x.tramiteId === t)!.documentos;
      const corto = (t: string) => de(t).map((d) => [d.tipoDocumento, d.destino, d.ubicacion]);

      expect(corto(tOrg)).toEqual([['licencia_transito', 'pasa_por_flit', 'organismo']]);
      expect(de(tOrg)[0]).toMatchObject({ documentoId: null, alerta: false }); // aprobado hoy: bajo el umbral
      expect(de(tOrg)[0]!.dias).toBeLessThanOrEqual(1);
      expect(corto(tIn)).toEqual([['licencia_transito', 'lo_gestiona_el_cliente', 'fuera_de_flito']]);
      expect(de(tIn)[0]).toMatchObject({ documentoId: dIn, dias: null, alerta: false });
      expect(corto(tCo)).toEqual([['licencia_transito', 'llega_por_correo', 'organismo']]);
      expect(typeof de(tCo)[0]!.dias).toBe('number');
      expect(corto(tFl)).toEqual([['licencia_transito', 'pasa_por_flit', 'en_flit']]);
      const n2 = (await leerDocumentosEnFlit(db, { alcance: OPERACIONES, hoy })).documentos.find((d) => d.documentoId === dFl)!;
      expect(de(tFl)[0]).toMatchObject({ dias: n2.dias, alerta: n2.alerta, desde: n2.llegoEn.toISOString() });
      expect(corto(tCam)).toEqual([['licencia_transito', 'directo_al_cliente', 'en_camino_al_cliente']]);
      expect(corto(tEnt)).toEqual([['licencia_transito', 'directo_al_cliente', 'entregado']]);
      expect(de(tEnt)[0]!.dias).toBeNull();
    });
  });

  it('los días en el organismo son los del pool: con el umbral vencido, alerta', async () => {
    await conMundo(async (m) => {
      await parametros(m, { dias: 1 });
      const p = placaZZ();
      const t = await tramite(m, { aprobado: new Date(Date.now() - 10 * DIA_MS) });
      await conPlaca(m, t, p);
      const d = (await buscarHistorialPlaca(p, OPERACIONES, TODO)).tramites[0]!.documentos[0]!;
      expect(d.ubicacion).toBe('organismo');
      expect(d.dias).toBeGreaterThanOrEqual(1);
      expect(d.alerta).toBe(true);
    });
  });
});
