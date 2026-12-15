// Épica #15055, B3 (ADR-0065) — Migración 0373: catálogo único «Motivos de viaje» (dónde se usa cada motivo y las cuatro
// causales de viaje adicional) y viajes adicionales con causal del catálogo y gestor.
//
// Contra PostgreSQL de verdad (se SALTA sin TEST_DATABASE_URL), en una transacción con ROLLBACK y sobre COPIAS vacías de las
// tablas en un esquema propio, devueltas al estado de antes de la 0373. Así cada caso parte del catálogo que necesita («Otro»
// presente, renombrado o inactivo), da igual lo que haya en la base, y las tablas reales no se bloquean.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type postgres from 'postgres';
import { scanForTxControl } from '../../src/scripts/db-apply.js';
import { flitoLogisticaMotivosLlegada, flitoTramiteViajesLogistica } from '../../src/db/schema.js';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/db/migrations');
const ARCHIVO = '0373_flito_logistica_motivos_viaje.sql';
const SQL = readFileSync(path.join(DIR, ARCHIVO), 'utf8');
const SIN_COMENTARIOS = SQL.replace(/--[^\n]*/g, '');
const CAUSALES = ['Devolución', 'Segunda entrega', 'Documento faltante', 'Otro'];

describe('0373 — análisis estático', () => {
  it('cabecera, número único, sin BEGIN/COMMIT y sin `$$` sin etiqueta', () => {
    expect(SQL.split('\n')[0]).toBe(`-- ${ARCHIVO}`);
    expect(SQL).toMatch(/Épica #15055/);
    expect(readdirSync(DIR).filter((f) => f.startsWith('0373_'))).toEqual([ARCHIVO]);
    expect(scanForTxControl(ARCHIVO, SQL)).toEqual([]);
    expect(SIN_COMENTARIOS).not.toMatch(/\$\$/);
  });

  it('no reescribe viajes: ningún UPDATE ni DELETE sobre `flito_tramite_viajes_logistica`', () => {
    expect(SIN_COMENTARIOS).not.toMatch(/(UPDATE|DELETE FROM)\s+flito_tramite_viajes_logistica/);
  });

  it('los CHECK y los índices nuevos se llaman igual en el SQL y en Drizzle', () => {
    const checks = [...SIN_COMENTARIOS.matchAll(/ADD CONSTRAINT (\w+)/g)].map((m) => m[1]!);
    const indices = [...SIN_COMENTARIOS.matchAll(/CREATE INDEX IF NOT EXISTS (\w+)/g)].map((m) => m[1]!);
    expect(checks).toHaveLength(4);
    expect(indices).toHaveLength(2);
    const tablas = [flitoLogisticaMotivosLlegada, flitoTramiteViajesLogistica].map((t) => getTableConfig(t));
    const enDrizzle = tablas.flatMap((t) => [...t.checks.map((c) => c.name), ...t.indexes.map((i) => i.config.name)]);
    expect(enDrizzle).toEqual(expect.arrayContaining([...checks, ...indices]));
  });
});

type Tx = postgres.TransactionSql;
interface Motivo {
  id: string; nombre: string; activo: boolean; orden: number; clave: string | null;
  usa_en_llegada: boolean; usa_en_viaje_adicional: boolean; exige_detalle: boolean; updated_at: Date;
}

const ESQUEMA = 'prueba_0373';
const TABLAS = ['flito_logistica_motivos_llegada', 'flito_tramite_viajes_logistica', 'flito_proveedores_logistica', 'permisos_funciones'];
const TRAMITE = '7d2f4a10-0b1c-4d2e-9f30-a1b2c3d4e5f6';
const PROVEEDOR = '0b8f6d1e-2a3c-4e5f-8a9b-0c1d2e3f4a5b';
const ANTES = '2026-01-01T00:00:00.000Z';

/** Las copias como estaban antes de la 0373, con el catálogo de la 0276 y la 0363, menos «Otro»: lo pone cada caso. */
async function partirDeAntes(tx: Tx): Promise<void> {
  await tx.unsafe(`CREATE SCHEMA ${ESQUEMA}`);
  for (const t of TABLAS) await tx.unsafe(`CREATE TABLE ${ESQUEMA}.${t} (LIKE public.${t} INCLUDING ALL)`);
  await tx.unsafe(`SET LOCAL search_path = ${ESQUEMA}, public`);
  await tx.unsafe(`
    ALTER TABLE flito_logistica_motivos_llegada
      DROP COLUMN IF EXISTS usa_en_llegada, DROP COLUMN IF EXISTS usa_en_viaje_adicional, DROP COLUMN IF EXISTS exige_detalle;
    ALTER TABLE flito_tramite_viajes_logistica
      DROP COLUMN IF EXISTS motivo_id, DROP COLUMN IF EXISTS gestor,
      DROP COLUMN IF EXISTS proveedor_logistica_id, DROP COLUMN IF EXISTS transportadora;
    ALTER TABLE flito_tramite_viajes_logistica ALTER COLUMN motivo SET NOT NULL;
    INSERT INTO flito_proveedores_logistica (id) VALUES ('${PROVEEDOR}');
    INSERT INTO flito_logistica_motivos_llegada (nombre, activo, orden, clave, updated_at) VALUES
      ('Sin dirección de entrega al recoger', true, 10, NULL, '${ANTES}'),
      ('Apagado', false, 40, NULL, '${ANTES}'),
      ('Ruta por FLIT', true, 40, 'ruta_por_flit', '${ANTES}'),
      ('Llega por correo / externo', true, 50, 'correo_externo', '${ANTES}');`);
}

async function ponerMotivo(tx: Tx, nombre: string, activo: boolean, clave: string | null = null): Promise<string> {
  const [m] = await tx`INSERT INTO flito_logistica_motivos_llegada (nombre, activo, orden, clave, updated_at)
    VALUES (${nombre}, ${activo}, 30, ${clave}, ${ANTES}) RETURNING id`;
  return m!.id as string;
}
/** `unsafe` (sin sentencia preparada): las mismas lecturas van antes y después de que la 0373 agregue columnas. */
const catalogo = (tx: Tx) => tx.unsafe<Motivo[]>('SELECT * FROM flito_logistica_motivos_llegada ORDER BY orden, nombre');
const usos = (m: Motivo | undefined) => m && [m.activo, m.usa_en_llegada, m.usa_en_viaje_adicional, m.exige_detalle];

/** El código de PostgreSQL con que falla `fn`, o null si pasa. En un SAVEPOINT: la transacción sigue viva. */
async function codigoDe(tx: Tx, fn: (sp: Tx) => Promise<unknown>): Promise<string | null> {
  try { await tx.savepoint((sp) => fn(sp)); return null; } catch (e) { return (e as { code: string }).code; }
}

describe.skipIf(!URL_BASE)('0373 — aplicar ×2 sobre PostgreSQL', () => {
  let sql: postgres.Sql;
  beforeAll(() => { sql = abrirBase(); });
  afterAll(async () => { await sql?.end(); });

  const conAntes = (fn: (tx: Tx) => Promise<void>) => enTx(sql, async (tx) => { await partirDeAntes(tx); await fn(tx); });

  it('«Otro» activo: se adopta con su id y sirve para los dos usos; lo demás no cambia; la 2.ª pasada tampoco', async () => {
    await conAntes(async (tx) => {
      const otro = await ponerMotivo(tx, 'Otro', true);
      const antes = await catalogo(tx);
      await tx.unsafe(SQL);
      const primera = await catalogo(tx);
      expect(primera).toHaveLength(antes.length + 3);
      const por = (nombre: string) => primera.find((m) => m.nombre === nombre);
      // [activo, al pasar por FLIT, viaje adicional, exige texto]
      expect(por('Otro')!.id).toBe(otro);
      expect(usos(por('Otro'))).toEqual([true, true, true, true]);
      for (const nombre of ['Devolución', 'Segunda entrega', 'Documento faltante']) {
        expect(usos(por(nombre)), nombre).toEqual([true, false, true, false]);
      }
      for (const viejo of antes.filter((m) => m.id !== otro)) {
        expect(primera.find((m) => m.id === viejo.id)).toEqual({
          ...viejo, usa_en_llegada: true, usa_en_viaje_adicional: false, exige_detalle: false,
        });
      }
      await tx.unsafe(SQL);
      expect(await catalogo(tx)).toEqual(primera);
    });
  });

  it('«Otro» renombrado: no se toca y nace un «Otro» solo para viajes adicionales', async () => {
    await conAntes(async (tx) => {
      const renombrado = await ponerMotivo(tx, 'Otro motivo', true);
      await tx.unsafe(SQL);
      await tx.unsafe(SQL);
      const todos = await catalogo(tx);
      expect(usos(todos.find((m) => m.id === renombrado))).toEqual([true, true, false, false]);
      const nuevos = todos.filter((m) => m.nombre === 'Otro');
      expect(nuevos).toHaveLength(1);
      expect(usos(nuevos[0])).toEqual([true, false, true, true]);
    });
  });

  it('una causal inactiva (aunque cambie la mayúscula) se reactiva solo para viajes: no vuelve a «Mi ruta»', async () => {
    await conAntes(async (tx) => {
      const otro = await ponerMotivo(tx, 'OTRO', false);
      await tx.unsafe(SQL);
      await tx.unsafe(SQL);
      const m = (await catalogo(tx)).find((x) => x.id === otro);
      expect(m!.nombre).toBe('OTRO');
      expect(usos(m)).toEqual([true, false, true, true]);
    });
  });

  it('la 2.ª pasada respeta lo que Operaciones cambió después: nombre, estado y uso', async () => {
    await conAntes(async (tx) => {
      await ponerMotivo(tx, 'Otro', true);
      await tx.unsafe(SQL);
      await tx`UPDATE flito_logistica_motivos_llegada SET nombre = 'Devolución al cliente' WHERE nombre = 'Devolución'`;
      await tx`UPDATE flito_logistica_motivos_llegada SET activo = false WHERE nombre = 'Segunda entrega'`;
      await tx`UPDATE flito_logistica_motivos_llegada SET usa_en_viaje_adicional = false WHERE nombre = 'Otro'`;
      const editado = await catalogo(tx);
      await tx.unsafe(SQL);
      expect(await catalogo(tx)).toEqual(editado);
    });
  });

  it('una causal con el nombre de un motivo del sistema detiene la migración y dice cuál', async () => {
    await conAntes(async (tx) => {
      await ponerMotivo(tx, 'Otro', true, 'clave_de_prueba');
      await expect(tx.savepoint((sp) => sp.unsafe(SQL))).rejects.toThrow(/0373: .* no se pueden adoptar: Otro/);
    });
  });

  it('los viajes ya registrados quedan intactos, también uno en cero: sin causal de catálogo y sin gestor', async () => {
    await conAntes(async (tx) => {
      await tx`INSERT INTO flito_tramite_viajes_logistica (tramite_id, numero, modo, valor, tarifa_vigente, motivo, motivo_detalle) VALUES
        (${TRAMITE}, 2, 'inicial', 45000, 45000, 'devolucion', NULL),
        (${TRAMITE}, 3, 'manual', 0, NULL, 'otro', 'Portería cerrada')`;
      const viajes = () => tx.unsafe('SELECT * FROM flito_tramite_viajes_logistica ORDER BY numero');
      const antes = await viajes();
      await tx.unsafe(SQL);
      await tx.unsafe(SQL);
      expect([...await viajes()]).toEqual(antes.map((v) => ({
        ...v, motivo_id: null, gestor: null, proveedor_logistica_id: null, transportadora: null,
      })));
    });
  });

  it('los CHECK del viaje: causal siempre, y proveedor o transportadora según el gestor', async () => {
    await conAntes(async (tx) => {
      await tx.unsafe(SQL);
      const [{ id: causal }] = await tx`SELECT id FROM flito_logistica_motivos_llegada WHERE nombre = 'Devolución'` as unknown as [{ id: string }];
      let numero = 2;
      const insertar = (v: { motivo?: string; motivoId?: string; gestor?: string; proveedor?: string; transportadora?: string }) =>
        codigoDe(tx, (sp) => sp`INSERT INTO flito_tramite_viajes_logistica
          (tramite_id, numero, modo, valor, motivo, motivo_id, gestor, proveedor_logistica_id, transportadora)
          VALUES (${TRAMITE}, ${numero++}, 'manual', 12000, ${v.motivo ?? null}, ${v.motivoId ?? null}, ${v.gestor ?? null},
                  ${v.proveedor ?? null}, ${v.transportadora ?? null})`);

      expect(await insertar({ motivo: 'devolucion' }), 'un pod viejo durante el despliegue').toBeNull();
      expect(await insertar({ motivoId: causal, gestor: 'proveedor', proveedor: PROVEEDOR })).toBeNull();
      expect(await insertar({ motivoId: causal, gestor: 'tercero', transportadora: 'Envíos Demo' })).toBeNull();

      const CHECK = '23514';
      expect(await insertar({ gestor: 'proveedor', proveedor: PROVEEDOR }), 'sin causal').toBe(CHECK);
      expect(await insertar({ motivoId: causal, gestor: 'proveedor' }), 'proveedor sin id').toBe(CHECK);
      expect(await insertar({ motivoId: causal, gestor: 'proveedor', proveedor: PROVEEDOR, transportadora: 'X' }), 'los dos').toBe(CHECK);
      expect(await insertar({ motivoId: causal, gestor: 'tercero' }), 'tercero sin nombre').toBe(CHECK);
      expect(await insertar({ motivoId: causal, gestor: 'tercero', transportadora: '  ' }), 'nombre en blanco').toBe(CHECK);
      expect(await insertar({ motivoId: causal, gestor: 'tercero', proveedor: PROVEEDOR, transportadora: 'X' }), 'tercero con proveedor').toBe(CHECK);
      expect(await insertar({ motivoId: causal, proveedor: PROVEEDOR }), 'proveedor sin gestor').toBe(CHECK);
      expect(await insertar({ motivoId: causal, transportadora: 'X' }), 'transportadora sin gestor').toBe(CHECK);
      expect(await insertar({ motivoId: causal, gestor: 'flito' }), 'gestor desconocido').toBe(CHECK);

      expect(await insertar({ motivoId: TRAMITE }), 'causal inexistente').toBe('23503');
      expect(await codigoDe(tx, (sp) => sp`DELETE FROM flito_logistica_motivos_llegada WHERE id = ${causal}`), 'causal en uso').toMatch(/^(23503|23001)$/);
    });
  });

  it('los CHECK del catálogo: al menos un uso, y los del sistema solo al pasar por FLIT', async () => {
    await conAntes(async (tx) => {
      await tx.unsafe(SQL);
      const cambiar = (donde: string, llegada: boolean, viaje: boolean) => codigoDe(tx, (sp) => sp`
        UPDATE flito_logistica_motivos_llegada SET usa_en_llegada = ${llegada}, usa_en_viaje_adicional = ${viaje} WHERE nombre = ${donde}`);
      expect(await cambiar('Apagado', true, true)).toBeNull();
      expect(await cambiar('Apagado', false, false)).toBe('23514');
      expect(await cambiar('Ruta por FLIT', true, true)).toBe('23514');
      expect(await cambiar('Ruta por FLIT', false, true)).toBe('23514');
    });
  });

  it('la función del catálogo queda con su descripción nueva y el mismo nombre', async () => {
    await conAntes(async (tx) => {
      await tx`INSERT INTO permisos_funciones SELECT * FROM public.permisos_funciones WHERE codigo = 'logistica.motivos.gestionar'`;
      await tx`UPDATE permisos_funciones SET descripcion = 'vieja'`;
      await tx.unsafe(SQL);
      const [f] = await tx`SELECT nombre_negocio, descripcion FROM permisos_funciones WHERE codigo = 'logistica.motivos.gestionar'`;
      expect(f!.nombre_negocio).toBe('Gestionar catálogos de Logística');
      expect(f!.descripcion).toMatch(/motivos de viaje y documentos que se recogen/);
    });
  });

  it('las cuatro causales quedan activas y ofrecidas en viajes adicionales', async () => {
    await conAntes(async (tx) => {
      await tx.unsafe(SQL);
      const ofrecidas = (await catalogo(tx)).filter((m) => m.activo && m.usa_en_viaje_adicional).map((m) => m.nombre);
      expect(ofrecidas).toEqual(CAUSALES);
    });
  });
});
