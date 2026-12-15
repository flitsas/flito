// Épica #15021 (B4) — la libreta de direcciones contra PostgreSQL de verdad, dentro de una transacción con ROLLBACK (se
// SALTA sin TEST_DATABASE_URL): CHECK y únicos parciales de la 0365, el servicio real (predeterminada, alias sin
// distinguir mayúsculas, tope, desactivar, alcance del proveedor), el IDOR del resolver, `guardar: true` en el tx del
// llamador, la copia al acta (B2a: cierre de OT directo al cliente con `direccionPredeterminadaDe`) y la FK
// `ON DELETE SET NULL` del acta. Los errores de PostgreSQL se provocan dentro de un SAVEPOINT para no abortar el tx.
import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import * as schema from '../../src/db/schema.js';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';
import { proveedorLogistica } from '../helpers/proveedor-padre.js';

const actual: { db: ReturnType<typeof drizzle<typeof schema>> | null } = { db: null };
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/services/storage.js', () => ({
  uploadEntityDocument: vi.fn().mockResolvedValue('k'), presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn(),
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica.acta-pdf.js', () => ({ generarActaPdf: vi.fn().mockResolvedValue('pdf') }));
vi.mock('../../src/db/client.js', () => ({
  db: new Proxy({}, {
    get(_t, prop) {
      if (prop === 'transaction') return (fn: (tx: unknown) => unknown) => fn(actual.db);
      const d = actual.db as unknown as Record<string | symbol, unknown>;
      const v = d[prop];
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(d) : v;
    },
  }),
  getPoolStats: vi.fn(),
}));

const svc = await import('../../src/modules/flito-logistica/flito-logistica-direcciones.service.js');
const { resolverDireccionEntrega, direccionPredeterminadaDe } = await import('../../src/modules/flito-logistica/flito-logistica.direccion-entrega.js');
const { crearTramo } = await import('../../src/modules/flito-logistica/flito-logistica-traslados.nucleo.js');

type Tx = postgres.TransactionSql;
let n = 0;
const sello = () => `${String(Date.now()).slice(-6)}${n++}`;

interface Mundo {
  tx: Tx; A: string; op: number; mensajero: number; org: string;
  /** De A, gestionadas por FLITO: `cia` con dirección en la ficha, `otra` sin ella. */
  cia: number; otra: number;
  /** De otro proveedor (B), y una de A que se autogestiona: fuera del alcance de A. */
  ajena: number; autogestionada: number;
  ctx: { userId: number; username: string; role: string; operaAjenas: boolean; alcance: { enlace: 'ninguno' } };
}

async function conMundo(fn: (m: Mundo) => Promise<void>) {
  const sql = abrirBase();
  try {
    await enTx(sql, async (tx) => {
      actual.db = drizzle(Object.assign(tx, { options: sql.options }) as unknown as postgres.Sql, { schema });
      const prov = async (nombre: string) => proveedorLogistica(tx, { nombre: `${nombre} ${sello()}`, nit: `9${sello()}`, contacto: 'Ana', telefono: '3001112233' });
      const A = await prov('Libreta A'); const B = await prov('Libreta B');
      const usuario = async (role: string) => (await tx`INSERT INTO users (username, name, password_hash, role, active)
        VALUES (${`e15021d-${sello()}`}, 'Usuario', 'x', ${role}, true) RETURNING id`)[0]!.id as number;
      const cliente = async (proveedor: string, o: { address?: string; city?: string; autogestionable?: boolean } = {}) => (await tx`
        INSERT INTO clients (name, document, flito_proveedor_logistica_id, logistica_autogestionable, address, city)
        VALUES (${`Cia ${sello()}`}, ${`D${sello()}`}, ${proveedor}, ${o.autogestionable ?? false}, ${o.address ?? null}, ${o.city ?? null})
        RETURNING id`)[0]!.id as number;
      const op = await usuario('admin');
      const org = (await tx`SELECT codigo FROM organismos_transito_config LIMIT 1`)[0]?.codigo as string
        ?? (await tx`INSERT INTO organismos_transito_config (codigo, activo) VALUES ('99999', true) RETURNING codigo`)[0]!.codigo as string;
      await fn({
        tx, A, op, org, mensajero: await usuario('mensajero'),
        cia: await cliente(A, { address: ' Carrera 50 # 10-20 ', city: 'Medellín' }), otra: await cliente(A),
        ajena: await cliente(B), autogestionada: await cliente(A, { autogestionable: true }),
        ctx: { userId: op, username: 'op.e15021', role: 'admin', operaAjenas: true, alcance: { enlace: 'ninguno' } },
      });
    });
  } finally { actual.db = null; await sql.end(); }
}

/** Corre `fn` en un SAVEPOINT y devuelve el SQLSTATE y la restricción con que falló. */
async function falla(m: Mundo, fn: (sp: Tx) => Promise<unknown>): Promise<{ code?: string; constraint?: string }> {
  try { await m.tx.savepoint((sp) => fn(sp as Tx)); } catch (e) {
    const pg = e as { code?: string; constraint_name?: string };
    return { code: pg.code, constraint: pg.constraint_name };
  }
  throw new Error('se esperaba un error de PostgreSQL');
}

const datos = (alias: string, o: Partial<Record<'indicaciones' | 'contactoNombre' | 'contactoTelefono', string>> = {}) => ({
  alias, direccion: `Calle ${alias}`, municipio: 'Loma Verde',
  indicaciones: o.indicaciones ?? null, contactoNombre: o.contactoNombre ?? null, contactoTelefono: o.contactoTelefono ?? null,
});
const admin = (m: Mundo) => ({ usuarioId: m.op, alcance: { enlace: 'ninguno' as const } });
const marcas = async (m: Mundo, companiaId: number = m.cia) => (await m.tx`SELECT alias, predeterminada FROM flito_cliente_direcciones
  WHERE compania_id = ${companiaId} AND activa ORDER BY lower(alias)`).map((f) => `${f.alias}:${f.predeterminada}`);

describe.skipIf(!URL_BASE)('libreta de direcciones (PostgreSQL, tx con ROLLBACK)', () => {
  it('0365: CHECK de texto y de la marca, únicos parciales por compañía (alias sin mayúsculas, una predeterminada activa)', async () => {
    await conMundo(async (m) => {
      const fila = (o: Partial<{ alias: string; municipio: string; predeterminada: boolean; activa: boolean; compania: number }> = {}) =>
        (sp: Tx) => sp`INSERT INTO flito_cliente_direcciones (compania_id, alias, direccion, municipio, predeterminada, activa, creado_por_id)
          VALUES (${o.compania ?? m.cia}, ${o.alias ?? 'Sede'}, 'Calle 1', ${o.municipio ?? 'Loma Verde'}, ${o.predeterminada ?? false}, ${o.activa ?? true}, ${m.op})
          RETURNING id`;
      expect(await falla(m, fila({ alias: '   ' }))).toEqual({ code: '23514', constraint: 'ck_flito_cli_dir_alias' });
      expect(await falla(m, fila({ municipio: '' }))).toEqual({ code: '23514', constraint: 'ck_flito_cli_dir_municipio' });
      expect(await falla(m, fila({ predeterminada: true, activa: false }))).toEqual({ code: '23514', constraint: 'ck_flito_cli_dir_predeterminada_activa' });

      const [{ id }] = await fila({ alias: 'Sede', predeterminada: true })(m.tx);
      expect(await falla(m, fila({ alias: 'SEDE' }))).toEqual({ code: '23505', constraint: 'uq_flito_cli_dir_alias' });
      expect(await falla(m, fila({ alias: 'Bodega', predeterminada: true }))).toEqual({ code: '23505', constraint: 'uq_flito_cli_dir_predeterminada' });
      // Por compañía: otra puede tener su «Sede» predeterminada.
      await expect(fila({ alias: 'Sede', predeterminada: true, compania: m.otra })(m.tx)).resolves.toHaveLength(1);
      // Desactivada (nunca se borra), su alias y la marca quedan libres.
      await m.tx`UPDATE flito_cliente_direcciones SET activa = false, predeterminada = false WHERE id = ${id}`;
      await expect(fila({ alias: 'sede', predeterminada: true })(m.tx)).resolves.toHaveLength(1);
    });
  });

  it('servicio: la primera queda predeterminada, la marca se mueve, alias repetido 409, desactivar quita la marca y el contacto y no borra', async () => {
    await conMundo(async (m) => {
      const a = await svc.crearDireccion(m.cia, { datos: datos('Bodega', { contactoNombre: 'Contacto Demo', contactoTelefono: '3000000101' }) }, admin(m));
      expect(a).toMatchObject({ predeterminada: true, activa: true, contactoTelefono: '3000000101' }); // D7: sin predeterminada activa
      const b = await svc.crearDireccion(m.cia, { datos: datos('Sede') }, admin(m));
      expect(b.predeterminada).toBe(false);
      await svc.crearDireccion(m.cia, { datos: datos('Oficina'), predeterminada: true }, admin(m));
      expect(await marcas(m)).toEqual(['Bodega:false', 'Oficina:true', 'Sede:false']); // P5: en la misma transacción

      await expect(svc.crearDireccion(m.cia, { datos: datos('BODEGA') }, admin(m))).rejects.toMatchObject({ status: 409, codigo: 'DIRECCION_ALIAS_REPETIDO' });
      await expect(svc.actualizarDireccion(b.id, { alias: 'oficina' }, admin(m))).rejects.toMatchObject({ status: 409, codigo: 'DIRECCION_ALIAS_REPETIDO' });
      await expect(svc.actualizarDireccion(b.id, { alias: 'SEDE' }, admin(m))).resolves.toMatchObject({ alias: 'SEDE' }); // consigo misma no choca
      await svc.actualizarDireccion(a.id, { predeterminada: true }, admin(m));
      expect(await marcas(m)).toEqual(['Bodega:true', 'Oficina:false', 'SEDE:false']);

      await expect(svc.desactivarDireccion(a.id, admin(m))).resolves.toMatchObject({ activa: false, predeterminada: false });
      // Minimización (Ley 1581, docs/privacy/retencion-flito-logistica.md): la desactivada pierde el contacto.
      const [fila] = await m.tx`SELECT activa, predeterminada, actualizado_por_id, contacto_nombre, contacto_telefono
        FROM flito_cliente_direcciones WHERE id = ${a.id}`;
      expect(fila).toEqual({ activa: false, predeterminada: false, actualizado_por_id: m.op, contacto_nombre: null, contacto_telefono: null });
      await expect(svc.desactivarDireccion(a.id, admin(m))).rejects.toMatchObject({ status: 404, codigo: 'DIRECCION_NO_ENCONTRADA' });
      await expect(svc.actualizarDireccion(a.id, { alias: 'Otra' }, admin(m))).rejects.toMatchObject({ status: 404 });

      // El alias de la desactivada queda libre y, sin predeterminada activa, la nueva la toma.
      await expect(svc.crearDireccion(m.cia, { datos: datos('bodega') }, admin(m))).resolves.toMatchObject({ predeterminada: true });
      const libreta = await svc.direccionesDeCompania(m.cia, { enlace: 'ninguno' });
      expect(libreta.direcciones.map((d) => `${d.alias}:${d.predeterminada}`)).toEqual(['bodega:true', 'Oficina:false', 'SEDE:false']);
      expect(libreta.ficha).toEqual({ direccion: 'Carrera 50 # 10-20', municipio: 'Medellín' });
      // UX §3: la predeterminada primero, aunque no sea la primera por alias.
      await svc.actualizarDireccion(b.id, { predeterminada: true }, admin(m));
      const reordenada = await svc.direccionesDeCompania(m.cia, { enlace: 'ninguno' });
      expect(reordenada.direcciones.map((d) => `${d.alias}:${d.predeterminada}`)).toEqual(['SEDE:true', 'bodega:false', 'Oficina:false']);
    });
  });

  it('tope de 50 activas → 409 `DIRECCIONES_TOPE`; desactivar una deja sitio', async () => {
    await conMundo(async (m) => {
      await m.tx`INSERT INTO flito_cliente_direcciones (compania_id, alias, direccion, municipio, creado_por_id)
        SELECT ${m.cia}::int, 'Sede ' || g, 'Calle ' || g, 'Loma Verde', ${m.op}::int FROM generate_series(1, 50) g`;
      await expect(svc.crearDireccion(m.cia, { datos: datos('Una más') }, admin(m))).rejects.toMatchObject({ status: 409, codigo: 'DIRECCIONES_TOPE' });
      await m.tx`UPDATE flito_cliente_direcciones SET activa = false WHERE compania_id = ${m.cia} AND alias = 'Sede 1'`;
      await expect(svc.crearDireccion(m.cia, { datos: datos('Una más') }, admin(m))).resolves.toMatchObject({ alias: 'Una más' });
    });
  });

  it('alcance del proveedor: sus compañías gestionadas; ajena o autogestionada → 404 al leer, 403 al escribir', async () => {
    await conMundo(async (m) => {
      const deA = { enlace: 'proveedor' as const, proveedorId: m.A };
      expect((await svc.companiasDeLaLibreta(deA)).map((c) => c.id).sort((x, y) => x - y)).toEqual([m.cia, m.otra].sort((x, y) => x - y));
      await expect(svc.direccionesDeCompania(m.cia, deA)).resolves.toMatchObject({ direcciones: [] });
      for (const fuera of [m.ajena, m.autogestionada]) {
        await expect(svc.direccionesDeCompania(fuera, deA)).rejects.toMatchObject({ status: 404, codigo: 'COMPANIA_NO_ENCONTRADA' });
        await expect(svc.crearDireccion(fuera, { datos: datos('Sede') }, { usuarioId: m.op, alcance: deA })).rejects.toMatchObject({ status: 403 });
      }
      expect(await marcas(m, m.ajena)).toEqual([]);
    });
  });

  it('R41 y R42 (ADR-0065): apagada con logística pendiente, su proveedor la ve y no la cambia; Operaciones sí; al encenderla, vuelve', async () => {
    await conMundo(async (m) => {
      const cia = m.autogestionada;
      const deA = { usuarioId: m.op, alcance: { enlace: 'proveedor' as const, proveedorId: m.A } };
      // Un trámite agregado a la cuenta y aún sin entregar: por él, la compañía apagada sigue al alcance de su proveedor.
      const [v] = await m.tx`INSERT INTO vehicles (plate) VALUES (${`Y${sello().slice(-6)}`}) RETURNING id`;
      const [t] = await m.tx`INSERT INTO flito_tramites (id_flit, sincronizado_en, vehiculo_id, compania_id, compania_nit, organismo_codigo, flit_estado)
        VALUES (${`F${sello()}`}, now(), ${v!.id}, ${cia}, '900', ${m.org}, 'Aprobado') RETURNING id`;
      await m.tx`INSERT INTO flito_excepciones_autogestion (tramite_id, concepto, motivo, creado_por_id) VALUES (${t!.id}, 'logistica', 'Agregado a la cuenta', ${m.op})`;

      const sede = await svc.crearDireccion(cia, { datos: datos('Sede') }, admin(m)); // Operaciones, con la compañía apagada
      const bodega = await svc.crearDireccion(cia, { datos: datos('Bodega') }, admin(m));
      const escrituras = (alias: string) => [
        () => svc.crearDireccion(cia, { datos: datos(alias) }, deA),
        () => svc.actualizarDireccion(sede.id, { municipio: 'Otro' }, deA),
        () => svc.actualizarDireccion(bodega.id, { predeterminada: true }, deA),
        () => svc.desactivarDireccion(bodega.id, deA),
      ];
      await expect(svc.direccionesDeCompania(cia, deA.alcance)).resolves.toMatchObject({ soloLectura: true, direcciones: [{ alias: 'Sede' }, { alias: 'Bodega' }] });
      await expect(svc.direccionesDeCompania(cia, { enlace: 'ninguno' })).resolves.toMatchObject({ soloLectura: false });
      for (const escribir of escrituras('Nueva')) await expect(escribir()).rejects.toMatchObject({ status: 403, codigo: 'LIBRETA_SOLO_LECTURA' });
      expect(await marcas(m, cia)).toEqual(['Bodega:false', 'Sede:true']);

      await m.tx`UPDATE clients SET logistica_autogestionable = false WHERE id = ${cia}`;
      await expect(svc.direccionesDeCompania(cia, deA.alcance)).resolves.toMatchObject({ soloLectura: false });
      for (const escribir of escrituras('Nueva')) await expect(escribir()).resolves.toMatchObject({ companiaId: cia });
      expect(await marcas(m, cia)).toEqual(['Nueva:false', 'Sede:false']);
    });
  });

  it('resolver: `direccionId` ajeno, inactivo o inexistente → 422; `guardar: true` en el tx del llamador, con su 409', async () => {
    await conMundo(async (m) => {
      const propia = await svc.crearDireccion(m.cia, { datos: datos('Sede', { contactoTelefono: '3000000101' }) }, admin(m));
      const deOtra = await svc.crearDireccion(m.otra, { datos: datos('Sede') }, admin(m)); // mismo proveedor, otra compañía
      const vieja = await svc.crearDireccion(m.cia, { datos: datos('Vieja') }, admin(m));
      await svc.desactivarDireccion(vieja.id, admin(m));
      const resolver = (cuerpo: Parameters<typeof resolverDireccionEntrega>[1]['cuerpo']) =>
        resolverDireccionEntrega(actual.db as never, { companiaId: m.cia, cuerpo, usuarioId: m.op, soloLectura: false });

      for (const id of [deOtra.id, vieja.id, randomUUID()]) {
        await expect(resolver({ direccionId: id })).rejects.toMatchObject({ status: 422, codigo: 'DIRECCION_ENTREGA_NO_DISPONIBLE' });
      }
      await expect(resolver({ direccionId: propia.id })).resolves.toMatchObject({ direccionId: propia.id, contactoTelefono: '3000000101' });

      await expect(resolver({ libre: { direccion: 'Carrera 7', municipio: 'Loma Verde', alias: 'SEDE' }, guardar: true }))
        .rejects.toMatchObject({ status: 409, codigo: 'DIRECCION_ALIAS_REPETIDO' });
      const guardada = await resolver({ libre: { direccion: ' Carrera 7 # 1-2 ', municipio: 'Loma Verde', alias: 'Bodega' }, guardar: true });
      const [g] = await m.tx`SELECT alias, direccion, predeterminada, creado_por_id FROM flito_cliente_direcciones WHERE id = ${guardada!.direccionId}`;
      expect(g).toEqual({ alias: 'Bodega', direccion: 'Carrera 7 # 1-2', predeterminada: false, creado_por_id: m.op }); // ya había predeterminada
      await expect(resolver({ libre: { direccion: 'Carrera 8', municipio: 'Loma Verde' }, guardar: false }))
        .resolves.toMatchObject({ direccionId: null, direccion: 'Carrera 8' });
      expect(await marcas(m)).toEqual(['Bodega:false', 'Sede:true']); // `guardar: false` no toca la libreta
    });
  });

  it('B2a: cierre de OT directo al cliente con `direccionPredeterminadaDe` → el acta copia la dirección; la FK queda en SET NULL', async () => {
    await conMundo(async (m) => {
      // Contrato (Épica #15055): sin predeterminada activa en la libreta → null, AUNQUE la ficha tenga dirección (`m.cia`
      // la tiene); sin ninguna de las dos, null igual.
      await expect(direccionPredeterminadaDe(actual.db as never, m.cia)).resolves.toBeNull();
      await expect(direccionPredeterminadaDe(actual.db as never, m.otra)).resolves.toBeNull();
      const sede = await svc.crearDireccion(m.cia, {
        datos: datos('Sede', { indicaciones: 'Recepción del piso 5', contactoNombre: 'Laura Demo', contactoTelefono: '3000000101' }),
      }, admin(m));
      const direccionEntrega = await direccionPredeterminadaDe(actual.db as never, m.cia);
      expect(direccionEntrega).toMatchObject({ direccionId: sede.id });

      const [v] = await m.tx`INSERT INTO vehicles (plate) VALUES (${`Y${sello().slice(-6)}`}) RETURNING id`;
      const [t] = await m.tx`INSERT INTO flito_tramites (id_flit, sincronizado_en, vehiculo_id, compania_id, compania_nit, organismo_codigo, flit_estado)
        VALUES (${`F${sello()}`}, now(), ${v!.id}, ${m.cia}, '900', ${m.org}, 'Aprobado') RETURNING id`;
      const [doc] = await m.tx`INSERT INTO flito_logistica_documentos (tramite_id, tipo, estado, organismo_codigo, compania_id, vehiculo_id, proveedor_logistica_id)
        VALUES (${t!.id}, 'licencia_transito', 'clasificado', ${m.org}, ${m.cia}, ${v!.id}, ${m.A})
        RETURNING id, estado, tipo, tramite_id AS "tramiteId", proveedor_logistica_id AS "proveedorId"`;
      const r = await crearTramo(actual.db as never, {
        companiaId: m.cia, compania: { nombre: 'Cia', documento: '900' }, proveedorLogisticaId: m.A,
        origen: 'organismo', destino: 'cliente', medio: 'mensajero',
        documentos: [doc as unknown as { id: string; estado: string; tipo: string; tramiteId: string; proveedorId: string }],
        mensajeroId: m.mensajero, evento: { origen: 'cierre_ot', ref: randomUUID() }, direccion: null, estadoInicial: 'en_ruta',
        direccionEntrega: direccionEntrega!,
      }, m.ctx);

      const copia = async () => (await m.tx`SELECT direccion_entrega, direccion_municipio, direccion_indicaciones, direccion_id,
        contacto_nombre, contacto_telefono, contacto_documento FROM flito_logistica_actas WHERE id = ${r.actaId}`)[0];
      expect(await copia()).toEqual({
        direccion_entrega: 'Calle Sede', direccion_municipio: 'Loma Verde', direccion_indicaciones: 'Recepción del piso 5',
        direccion_id: sede.id, contacto_nombre: 'Laura Demo', contacto_telefono: '3000000101', contacto_documento: '900',
      });
      // Editar la libreta no cambia lo que ya salió en el acta (es una copia).
      await svc.actualizarDireccion(sede.id, { direccion: 'Calle nueva', contactoTelefono: null }, admin(m));
      expect(await copia()).toMatchObject({ direccion_entrega: 'Calle Sede', contacto_telefono: '3000000101' });
      // La app nunca borra; si alguien borra a mano, el acta conserva la copia y suelta el id.
      await m.tx`DELETE FROM flito_cliente_direcciones WHERE id = ${sede.id}`;
      expect(await copia()).toMatchObject({ direccion_entrega: 'Calle Sede', direccion_id: null });
    });
  });

  it('0366: las dos funciones cuelgan de la consola de logística y las tienen admin y proveedor', async () => {
    await conMundo(async (m) => {
      const filas = await m.tx`SELECT f.codigo, f.padre_codigo, array_agg(rf.rol_codigo ORDER BY rf.rol_codigo) AS roles
        FROM permisos_funciones f JOIN permisos_rol_funcion rf ON rf.funcion_codigo = f.codigo
        WHERE f.codigo IN ('logistica.direcciones.ver', 'logistica.direcciones.gestionar') GROUP BY 1, 2 ORDER BY 1`;
      expect(filas.map((f) => f.codigo)).toEqual(['logistica.direcciones.gestionar', 'logistica.direcciones.ver']);
      for (const f of filas) {
        expect(f.padre_codigo).toBe('accion.logistica.ver_consola');
        expect(f.roles).toEqual(expect.arrayContaining(['admin', 'proveedor']));
      }
    });
  });
});
