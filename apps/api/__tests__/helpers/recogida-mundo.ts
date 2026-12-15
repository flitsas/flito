// Épica #15021 (ADR-0062, bloque 1) — Fixtures de la recogida del día contra PostgreSQL de verdad, TODO dentro de una
// transacción con ROLLBACK (`enTx`): se SALTAN sin `TEST_DATABASE_URL`.
//
// `clienteDbDePrueba` reemplaza a `src/db/client.js` en cada fichero (`vi.mock(…, async () => (await import(…)).clienteDbDePrueba)`):
// su `db` apunta a la transacción del test y su `transaction()` abre un SAVEPOINT, así un error del servicio deshace SOLO lo
// suyo —como el ROLLBACK de producción— y el test puede afirmar que «no se creó nada».
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import * as schema from '../../src/db/schema.js';
import type { LogisticaCtx } from '../../src/modules/flito-logistica/flito-logistica.base.js';
import type { AlcanceResuelto } from '../../src/shared/middleware/frontera-enlace.js';
import { abrirBase, enTx, URL_BASE } from './base-en-tx.js';
import { proveedorLogistica } from './proveedor-padre.js';

export type Tx = postgres.TransactionSql;
type Db = ReturnType<typeof drizzle<typeof schema>>;

const estado: { db: Db | null; tx: Tx | null } = { db: null, tx: null };
let savepoints = 0;

export const clienteDbDePrueba = {
  db: new Proxy({}, {
    get(_t, prop) {
      if (prop === 'transaction') {
        return async (fn: (tx: unknown) => Promise<unknown>) => {
          const tx = estado.tx!;
          const nombre = `sp_recogida_${savepoints++}`;
          await tx.unsafe(`SAVEPOINT ${nombre}`);
          try {
            const r = await fn(estado.db);
            await tx.unsafe(`RELEASE SAVEPOINT ${nombre}`);
            return r;
          } catch (e) {
            await tx.unsafe(`ROLLBACK TO SAVEPOINT ${nombre}`);
            throw e;
          }
        };
      }
      const d = estado.db as unknown as Record<string | symbol, unknown>;
      const v = d[prop];
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(d) : v;
    },
  }),
  getPoolStats: () => ({}),
};

export const HAY_BASE = Boolean(URL_BASE);

let n = 0;
export const sello = (): string => `${String(Date.now()).slice(-6)}${n++}`;

export interface MundoRecogida {
  tx: Tx;
  /** Proveedores de logística. */
  A: string; B: string;
  operador: number;
  mensajeroA: number; mensajeroA2: number; mensajeroB: number; mensajeroFlito: number; inactivoA: number;
  /** Organismos: en ruta y fuera de ruta. */
  orgRuta: string; orgFuera: string;
  /** Compañías con la logística encendida: con el proveedor A, con el B y sin proveedor [SIN-PROVEEDOR]. */
  ciaA: number; ciaB: number; ciaSinProveedor: number;
}

/** Un código de organismo que no choca con los reales (numéricos). */
const codigoOrganismo = (): string => `Z${sello().slice(-4)}`;

export async function organismo(tx: Tx, enRuta: boolean): Promise<string> {
  const codigo = codigoOrganismo();
  await tx`INSERT INTO organismos_transito_config (codigo, alias, activo, logistica_en_ruta)
    VALUES (${codigo}, ${`Organismo ${codigo}`}, true, ${enRuta})
    ON CONFLICT (codigo) DO UPDATE SET logistica_en_ruta = EXCLUDED.logistica_en_ruta`;
  return codigo;
}

export async function compania(tx: Tx, proveedor: string | null, o: { autogestionable?: boolean; habilitadaEn?: Date | null } = {}): Promise<number> {
  const [c] = await tx`INSERT INTO clients (name, document, flito_proveedor_logistica_id, logistica_autogestionable, logistica_habilitada_en)
    VALUES (${`Cia recogida ${sello()}`}, ${`R${sello()}`}, ${proveedor}, ${o.autogestionable ?? false}, ${o.habilitadaEn?.toISOString() ?? null})
    RETURNING id`;
  return c!.id as number;
}

/** El mundo de la recogida dentro de una transacción que SIEMPRE se deshace. */
export async function conMundo(fn: (m: MundoRecogida) => Promise<void>): Promise<void> {
  const sql = abrirBase();
  try {
    await enTx(sql, async (tx) => {
      estado.tx = tx;
      estado.db = drizzle(Object.assign(tx, { options: sql.options }) as unknown as postgres.Sql, { schema });
      const prov = async (nombre: string) => proveedorLogistica(tx, { nombre: `${nombre} ${sello()}`, nit: `9${sello()}` });
      const A = await prov('Recogida A');
      const B = await prov('Recogida B');
      // Rol creado en el panel (ADR-0015): enlace proveedor, con las funciones del mensajero.
      const rolProv = `e15021_${sello()}`;
      await tx`INSERT INTO permisos_roles (codigo, nombre, tipo_enlace, tipo_principal, es_sistema, activo)
        VALUES (${rolProv}, ${rolProv}, 'proveedor', 'interno', false, true)`;
      await tx`INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
        SELECT ${rolProv}, funcion_codigo FROM permisos_rol_funcion WHERE rol_codigo = 'mensajero'`;
      const usuario = async (role: string, nombre: string, o: { activo?: boolean; proveedor?: string | null } = {}) => (await tx`
        INSERT INTO users (username, name, password_hash, role, active, flito_proveedor_id)
        VALUES (${`e15021-${sello()}`}, ${nombre}, 'x', ${role}, ${o.activo ?? true}, ${o.proveedor ?? null}) RETURNING id`)[0]!.id as number;
      await fn({
        tx, A, B,
        operador: await usuario('admin', 'Operadora'),
        mensajeroA: await usuario(rolProv, 'Mensajero A', { proveedor: A }),
        mensajeroA2: await usuario(rolProv, 'Mensajero A2', { proveedor: A }),
        mensajeroB: await usuario(rolProv, 'Mensajero B', { proveedor: B }),
        mensajeroFlito: await usuario('mensajero', 'Mensajero FLITO'),
        inactivoA: await usuario(rolProv, 'Inactivo A', { proveedor: A, activo: false }),
        orgRuta: await organismo(tx, true),
        orgFuera: await organismo(tx, false),
        ciaA: await compania(tx, A), ciaB: await compania(tx, B), ciaSinProveedor: await compania(tx, null),
      });
    });
  } finally {
    estado.db = null; estado.tx = null;
    await sql.end();
  }
}

export const OPERACIONES: AlcanceResuelto = { enlace: 'ninguno' };

export const ctxDe = (m: MundoRecogida, userId = m.operador, alcance: AlcanceResuelto = OPERACIONES): LogisticaCtx => ({
  userId, username: 'op', role: 'admin', operaAjenas: false, alcance,
});

export interface OpcionesTramite {
  cia?: number | null;
  org?: string | null;
  tipoTramite?: string;
  /** `null` = sin fecha de aprobación (entra por `created_at`). */
  aprobado?: Date | null;
  creado?: Date;
  estado?: string;
  flitEstado?: string;
}

/** Un trámite aprobado (por defecto: compañía A, organismo en ruta, aprobado ahora). */
export async function tramite(m: MundoRecogida, o: OpcionesTramite = {}): Promise<string> {
  const [v] = await m.tx`INSERT INTO vehicles (plate) VALUES (${`Y${sello().slice(-6)}`}) RETURNING id`;
  // Fechas como ISO: el INSERT dinámico de postgres-js no serializa `Date` con el tipo de parámetro sin resolver.
  const aprobado = o.aprobado === undefined ? new Date() : o.aprobado;
  const fila: Record<string, unknown> = {
    id_flit: `F${sello()}`, sincronizado_en: new Date().toISOString(), vehiculo_id: v!.id,
    compania_id: o.cia === undefined ? m.ciaA : o.cia, compania_nit: '900',
    organismo_codigo: o.org === undefined ? m.orgRuta : o.org,
    flit_estado: o.flitEstado ?? 'Aprobado', tipo_tramite: o.tipoTramite ?? 'Traspaso',
    fecha_aprobacion: aprobado ? aprobado.toISOString() : null,
  };
  if (o.creado) fila.created_at = o.creado.toISOString();
  if (o.estado) fila.estado = o.estado;
  const [t] = await m.tx`INSERT INTO flito_tramites ${m.tx(fila)} RETURNING id`;
  return t!.id as string;
}

/** Un documento ya materializado del trámite (copia organismo, compañía y vehículo del trámite). */
export async function documento(
  m: MundoRecogida, tramiteId: string, o: { tipo?: 'licencia_transito' | 'placa'; estado?: string; proveedor?: string | null } = {},
): Promise<string> {
  const [d] = await m.tx`INSERT INTO flito_logistica_documentos (tramite_id, tipo, estado, organismo_codigo, compania_id, vehiculo_id, proveedor_logistica_id)
    SELECT t.id, ${o.tipo ?? 'licencia_transito'}, ${o.estado ?? 'generado'}, t.organismo_codigo, t.compania_id, t.vehiculo_id, ${o.proveedor ?? null}
      FROM flito_tramites t WHERE t.id = ${tramiteId}
    RETURNING id`;
  return d!.id as string;
}

/**
 * Fija los parámetros de la recogida (fila única) dentro de la transacción del test. La lista obsoleta
 * `tipos_tramite_con_placa` (ADR-0063 §Reglas 5) ya no se toca aquí: los tests que prueban que se ignora la escriben a mano.
 */
export async function parametros(m: MundoRecogida, o: { dias?: number } = {}): Promise<void> {
  await m.tx`INSERT INTO flito_logistica_recogida_parametros (unica, dias_alerta_sin_recoger)
    VALUES (true, ${o.dias ?? 3})
    ON CONFLICT (unica) DO UPDATE SET dias_alerta_sin_recoger = EXCLUDED.dias_alerta_sin_recoger`;
}

/** La placa pasa a ser «por defecto» en el catálogo (dentro de la transacción): así se espera en todo trámite. */
export async function placaPorDefecto(m: MundoRecogida): Promise<void> {
  await m.tx`UPDATE flito_logistica_documentos_catalogo SET activo = true, por_defecto = true WHERE clave = 'placa'`;
}

export const lt = (tramiteId: string) => ({ tramiteId, tipoDocumento: 'licencia_transito' as const });
export const placa = (tramiteId: string) => ({ tramiteId, tipoDocumento: 'placa' as const });

/** Los conteos que un rechazo «todo o nada» no debe mover. */
export async function conteos(m: MundoRecogida): Promise<Record<string, number>> {
  const [c] = await m.tx`SELECT
    (SELECT count(*)::int FROM flito_logistica_recogidas) AS recogidas,
    (SELECT count(*)::int FROM flito_logistica_recogida_ots) AS ots,
    (SELECT count(*)::int FROM flito_logistica_recogida_items) AS items,
    (SELECT count(*)::int FROM flito_logistica_documentos) AS documentos,
    (SELECT count(*)::int FROM flito_logistica_recogida_exclusiones) AS exclusiones,
    (SELECT count(*)::int FROM flito_logistica_documento_eventos) AS eventos`;
  return c as unknown as Record<string, number>;
}

export async function rechazo(p: Promise<unknown>): Promise<Error & { codigo?: string; status?: number; extra?: unknown }> {
  try { await p; } catch (e) { return e as Error & { codigo?: string; status?: number; extra?: unknown }; }
  throw new Error('se esperaba un rechazo');
}
