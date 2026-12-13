// Épica #15021, bloque 5 (delta §3.3; P-B5-4) — El cálculo y el encolado de las alertas diarias de logística contra
// PostgreSQL de verdad, dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL):
//   · `cantidad` = la cifra de «Hoy» con el alcance del grupo y en el mismo instante (`cifras.conAlerta` y las OT con
//     `alerta`): el global con el de Operaciones, el grupo de un proveedor con el suyo;
//   · destinatarios: el global va a Operaciones; el líder del proveedor P recibe el conteo de P; el usuario del
//     proveedor con solo `ver` no recibe nada, ni un usuario con enlace a compañía, ni uno inactivo; los avisos no
//     llevan compañía, organismo ni referencia, ni push;
//   · con cantidad 0, ningún aviso; dos corridas dejan un aviso por usuario y tipo.
//   · `alerta_en_flit` (tanda 2): solo a Operaciones (el grupo global), con la cifra de la lectura de «En FLIT» de N2
//     (`leerDocumentosEnFlit`, los `documentos` con `alerta`) en el alcance sin enlace; el líder del proveedor dueño del
//     documento no la recibe aunque su alcance lo cuente.
// Datos sintéticos.
import { describe, it, expect, vi } from 'vitest';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);

const { HAY_BASE, OPERACIONES, conMundo, ctxDe, documento, lt, parametros, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { db } = await import('../../src/db/client.js');
const { leerDocumentosEnFlit } = await import('../../src/modules/flito-logistica/flito-logistica-flit.service.js');
const { enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js');
const { poolHoy } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { relojBogota } = await import('../../src/shared/utils/reloj-bogota.js');
const { usuariosConFuncion } = await import('../../src/shared/permisos-efectivos.js');
const { FUNCION_AVISO_LIDER } = await import('../../src/modules/flito-avisos/flito-avisos.escritura.js');
const { FUNCIONES_ALERTA, encolarAlertasLogistica, gruposDeAlerta } = await import('../../src/modules/flito-logistica/flito-logistica-alertas.service.js');

const deProveedor = (proveedorId: string) => ({ enlace: 'proveedor' as const, proveedorId });
/** Una semana después: lo aprobado y lo enviado hoy ya pasó el umbral (1 día hábil) y la OT sigue abierta. */
const UNA_SEMANA_MS = 7 * 86_400_000;

interface FilaAlerta {
  tipo: string; clave: string; cantidad: number | null; organismo_codigo: string | null; compania_id: number | null;
  ref_tipo: string | null; ref_id: string | null; push_estado: string;
}

async function alertasDe(m: MundoRecogida, usuarioId: number): Promise<FilaAlerta[]> {
  return await m.tx`SELECT tipo, clave, cantidad, organismo_codigo, compania_id, ref_tipo, ref_id::text AS ref_id, push_estado
    FROM flito_avisos_usuario WHERE usuario_id = ${usuarioId} AND tipo LIKE 'alerta\\_%' ORDER BY tipo, clave` as unknown as FilaAlerta[];
}

/** Un rol creado en el panel: copia las funciones de `base` sin las de `sin`, con el enlace dado. */
async function rolCopiado(m: MundoRecogida, base: string, enlace: 'proveedor' | 'compania', sin: string[] = []): Promise<string> {
  const rol = `e15021a_${sello()}`;
  await m.tx`INSERT INTO permisos_roles (codigo, nombre, tipo_enlace, tipo_principal, es_sistema, activo)
    VALUES (${rol}, ${rol}, ${enlace}, ${enlace === 'compania' ? 'externo' : 'interno'}, false, true)`;
  await m.tx`INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
    SELECT ${rol}, funcion_codigo FROM permisos_rol_funcion WHERE rol_codigo = ${base} AND funcion_codigo <> ALL(${m.tx.array(sin)}::text[])`;
  return rol;
}

async function usuario(
  m: MundoRecogida, role: string, o: { proveedor?: string | null; compania?: number | null; activo?: boolean } = {},
): Promise<number> {
  const [u] = await m.tx`INSERT INTO users (username, name, password_hash, role, active, flito_proveedor_id, compania_id)
    VALUES (${`e15021a-${sello()}`}, 'Usuario de alertas', 'x', ${role}, ${o.activo ?? true}, ${o.proveedor ?? null}, ${o.compania ?? null})
    RETURNING id`;
  return u!.id as number;
}

/** El elenco de las alertas, sobre el mundo de la recogida (el líder es el rol `proveedor`: `ver` + `asignar`, 0360). */
async function elenco(m: MundoRecogida) {
  const soloVer = await rolCopiado(m, 'proveedor', 'proveedor', [FUNCION_AVISO_LIDER]);
  const deCompania = await rolCopiado(m, 'proveedor', 'compania');
  return {
    liderA: await usuario(m, 'proveedor', { proveedor: m.A }),
    liderB: await usuario(m, 'proveedor', { proveedor: m.B }),
    liderAInactivo: await usuario(m, 'proveedor', { proveedor: m.A, activo: false }),
    soloVerA: await usuario(m, soloVer, { proveedor: m.A }),
    companiaConAsignar: await usuario(m, deCompania, { compania: m.ciaA }),
  };
}

/** Pool con alertas: A con un pendiente y una OT abierta; B con un pendiente. */
async function poolConAlertas(m: MundoRecogida): Promise<void> {
  await parametros(m, { dias: 1 });
  await tramite(m);
  await tramite(m, { cia: m.ciaB });
  await enviarRecogida({ documentos: [lt(await tramite(m))], asignaciones: [{ organismoCodigo: m.orgRuta, proveedorLogisticaId: m.A, mensajeroId: m.mensajeroA }] }, ctxDe(m));
  // «En FLIT»: una licencia de A que llegó hoy (sin línea viva); una semana después pasa `dias_alerta_en_flit` (3).
  await documento(m, await tramite(m), { estado: 'en_flit', proveedor: m.A });
}

/** La cifra de la pantalla «En FLIT» (N2) en ese instante y alcance: los documentos con `alerta`. */
const enFlitConAlerta = async (alcance: { enlace: 'ninguno' } | { enlace: 'proveedor'; proveedorId: string }, dia: string): Promise<number> =>
  (await leerDocumentosEnFlit(db, { alcance, hoy: dia })).documentos.filter((d) => d.alerta).length;

describe.skipIf(!HAY_BASE)('Épica #15021, bloque 5 — alertas diarias: grupos por alcance [P-B5-4]', () => {
  it('el admin con `operar` y `asignar` cae una vez, en el global; el líder, en el grupo de su proveedor; fuera quien solo ve, la compañía y el inactivo', async () => {
    await conMundo(async (m) => {
      const e = await elenco(m);
      // Precondición: el de compañía TIENE la función (el rol la copia); queda fuera por su enlace, no por la función.
      expect(await usuariosConFuncion(FUNCION_AVISO_LIDER)).toContain(e.companiaConAsignar);

      const grupos = await gruposDeAlerta(FUNCIONES_ALERTA.alerta_sin_recoger);
      expect(grupos[0]!.proveedorId).toBeNull();
      const global = grupos[0]!.usuarioIds;
      expect(global.filter((id) => id === m.operador)).toHaveLength(1);
      expect(grupos.find((g) => g.proveedorId === m.A)!.usuarioIds).toEqual([e.liderA]);
      expect(grupos.find((g) => g.proveedorId === m.B)!.usuarioIds).toEqual([e.liderB]);
      const todos = grupos.flatMap((g) => g.usuarioIds);
      for (const fuera of [e.soloVerA, e.companiaConAsignar, e.liderAInactivo, m.mensajeroA, m.mensajeroFlito]) {
        expect(todos).not.toContain(fuera);
      }
      expect(new Set(todos).size).toBe(todos.length);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021, bloque 5 — alertas diarias: cantidad y encolado [P-B5-4]', () => {
  it('cada grupo recibe la cifra de «Hoy» con su alcance y en el mismo instante; sin compañía, organismo, referencia ni push; con 0, sin aviso; dos corridas, un aviso', async () => {
    await conMundo(async (m) => {
      const e = await elenco(m);
      await poolConAlertas(m);
      const ahora = new Date(Date.now() + UNA_SEMANA_MS);
      const { dia } = relojBogota(ahora);

      const r1 = await encolarAlertasLogistica({ ahora });
      expect(r1.dia).toBe(dia);

      // «Hoy» en el mismo instante, con el alcance de cada grupo.
      const [hoyGlobal, hoyA, hoyB] = await Promise.all([
        poolHoy({}, OPERACIONES, { ahora }), poolHoy({}, deProveedor(m.A), { ahora }), poolHoy({}, deProveedor(m.B), { ahora }),
      ]);
      const otsConAlerta = (h: typeof hoyA) => h.ots.filter((o) => o.alerta).length;
      // Los datos del mundo dan cifras distintas por alcance: si el grupo P leyera «Hoy» sin enlace, el líder lo notaría.
      expect(hoyA.cifras.conAlerta).toBeGreaterThan(0);
      expect(hoyB.cifras.conAlerta).toBeGreaterThan(0);
      expect(hoyA.cifras.conAlerta).toBeLessThan(hoyGlobal.cifras.conAlerta);
      expect(otsConAlerta(hoyA)).toBe(1);
      expect(otsConAlerta(hoyB)).toBe(0);

      const sinNada = { organismo_codigo: null, compania_id: null, ref_tipo: null, ref_id: null, push_estado: 'no_aplica' };
      // [P-B5-4] `alerta_en_flit`: la misma cifra que «En FLIT» con el alcance de Operaciones. A también la vería en su
      // alcance (su documento): si el grupo de A la recibiera, su líder lo notaría.
      const enFlitGlobal = await enFlitConAlerta(OPERACIONES, dia);
      expect(enFlitGlobal).toBeGreaterThan(0);
      expect(await enFlitConAlerta(deProveedor(m.A), dia)).toBeGreaterThan(0);
      expect(await alertasDe(m, m.operador)).toEqual([
        { tipo: 'alerta_en_flit', clave: `alerta_en_flit:${dia}`, cantidad: enFlitGlobal, ...sinNada },
        { tipo: 'alerta_ot_abierta', clave: `alerta_ot_abierta:${dia}`, cantidad: otsConAlerta(hoyGlobal), ...sinNada },
        { tipo: 'alerta_sin_recoger', clave: `alerta_sin_recoger:${dia}`, cantidad: hoyGlobal.cifras.conAlerta, ...sinNada },
      ]);
      expect(await alertasDe(m, e.liderA)).toEqual([
        { tipo: 'alerta_ot_abierta', clave: `alerta_ot_abierta:${m.A}:${dia}`, cantidad: 1, ...sinNada },
        { tipo: 'alerta_sin_recoger', clave: `alerta_sin_recoger:${m.A}:${dia}`, cantidad: hoyA.cifras.conAlerta, ...sinNada },
      ]);
      // B no tiene OT: `alerta_ot_abierta` con 0 → ningún aviso de ese tipo.
      expect(await alertasDe(m, e.liderB)).toEqual([
        { tipo: 'alerta_sin_recoger', clave: `alerta_sin_recoger:${m.B}:${dia}`, cantidad: hoyB.cifras.conAlerta, ...sinNada },
      ]);
      for (const fuera of [e.soloVerA, e.companiaConAsignar, e.liderAInactivo, m.mensajeroA]) {
        expect(await alertasDe(m, fuera)).toEqual([]);
      }

      // Segunda corrida del mismo día: nada nuevo (la clave es idempotente).
      const r2 = await encolarAlertasLogistica({ ahora });
      expect([r2.porTipo.alerta_sin_recoger.creados, r2.porTipo.alerta_ot_abierta.creados, r2.porTipo.alerta_en_flit.creados]).toEqual([0, 0, 0]);
      // `alerta_en_flit`: un grupo y una cifra en esta corrida. Que el grupo de un proveedor no la reciba aunque su
      // usuario tenga la función de Operaciones lo prueba el caso siguiente.
      expect([r1.porTipo.alerta_en_flit.grupos, r1.porTipo.alerta_en_flit.conCantidad]).toEqual([1, 1]);
      expect(await alertasDe(m, m.operador)).toHaveLength(3);
      expect(await alertasDe(m, e.liderA)).toHaveLength(2);
      expect(await alertasDe(m, e.liderB)).toHaveLength(1);
    });
  });

  it('`alerta_en_flit` es solo del grupo global: un usuario de proveedor con la función de Operaciones (rol mal configurado) no la recibe', async () => {
    await conMundo(async (m) => {
      // Un rol con enlace `proveedor` que copia TODAS las funciones del operador (incluida `logistica.recogida.operar`).
      const [{ role: base }] = await m.tx`SELECT role FROM users WHERE id = ${m.operador}` as unknown as [{ role: string }];
      const rol = `e15021p_${sello()}`;
      await m.tx`INSERT INTO permisos_roles (codigo, nombre, tipo_enlace, tipo_principal, es_sistema, activo)
        VALUES (${rol}, ${rol}, 'proveedor', 'interno', false, true)`;
      await m.tx`INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
        SELECT ${rol}, funcion_codigo FROM permisos_rol_funcion WHERE rol_codigo = ${base}`;
      const [u] = await m.tx`INSERT INTO users (username, name, password_hash, role, active, flito_proveedor_id)
        VALUES (${`e15021p-${sello()}`}, 'Usuario proveedor con operar', 'x', ${rol}, true, ${m.A}) RETURNING id`;
      await parametros(m, { dias: 1 });
      await documento(m, await tramite(m), { estado: 'en_flit', proveedor: m.A });

      const r = await encolarAlertasLogistica({ ahora: new Date(Date.now() + UNA_SEMANA_MS) });
      expect(r.porTipo.alerta_en_flit.grupos).toBe(1);
      expect(await m.tx`SELECT tipo FROM flito_avisos_usuario WHERE usuario_id = ${u!.id} AND tipo = 'alerta_en_flit'`).toHaveLength(0);
      expect(await m.tx`SELECT tipo FROM flito_avisos_usuario WHERE usuario_id = ${m.operador} AND tipo = 'alerta_en_flit'`).toHaveLength(1);
    });
  });

  it('un proveedor sin nada con alerta: su líder no recibe ningún aviso', async () => {
    await conMundo(async (m) => {
      const e = await elenco(m);
      await parametros(m, { dias: 1 });
      await tramite(m); // solo A tiene un pendiente
      const ahora = new Date(Date.now() + UNA_SEMANA_MS);
      const hoyB = await poolHoy({}, deProveedor(m.B), { ahora });
      expect([hoyB.cifras.conAlerta, hoyB.ots.filter((o) => o.alerta).length]).toEqual([0, 0]);

      const r = await encolarAlertasLogistica({ ahora });
      expect(await alertasDe(m, e.liderB)).toEqual([]);
      expect((await alertasDe(m, e.liderA)).map((a) => a.tipo)).toEqual(['alerta_sin_recoger']);
      // El grupo B existe (tiene destinatario) pero no genera aviso.
      expect(r.porTipo.alerta_sin_recoger.grupos).toBeGreaterThan(r.porTipo.alerta_sin_recoger.conCantidad);
    });
  });
});
