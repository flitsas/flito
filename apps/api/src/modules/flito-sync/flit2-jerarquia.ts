// FLITO sync — jerarquía de compañías de concesión (padre-hijo) que trae el feed v3.5 de FLIT 2.
// Épica #14821, ADR-0054. Diseño: `docs/diseno/epica-14821-jerarquia-concesiones.md` §3-§4.
// Lo llama `flit2-lectura.service.ts` (por ítem y al final de la corrida, siempre bajo el candado de RN-09).
//
// Reglas (RN-JER-n; el resto vive en la cabecera de `flito-jerarquia.routes.ts`):
//   RN-JER-1  Solo este archivo escribe `flito_compania_flit2` y `flito_compania_flit2_cambios`.
//   RN-JER-2  Profundidad ≤ 2: un tenant con padre que a su vez es padre de otro → `profundidad_invalida` en
//             los dos extremos, sin vínculo de padre, un log sin PII y el feed sigue.
//   RN-JER-3  Clave `parentTenantId` AUSENTE = el feed no informa (v3.4): no se escribe nada. Presente con
//             `null` = sin padre: se desvincula. Un valor mal formado ya llega normalizado (adaptador).
//   RN-JER-4  Gana el último estado leído; sin guarda de `syncVersion` (FLIT 2: no es comparable entre trámites).
//             Aplicar el mismo estado dos veces no escribe nada ni deja `cambios` duplicados.
//   RN-JER-5  Vínculo por NIT exacto contra clientes VIGENTES (`clienteVigente()`, RN-CLI-9; mismo criterio que
//             `companiaPorNit`). Con varias sucursales del mismo NIT gana `branch_office, id`. Dos tenants con
//             el mismo NIT: uno solo se queda el cliente, el otro es `nit_duplicado`. FLITO nunca crea clientes.
//   RN-JER-6  Un cliente eliminado sale del vínculo en la corrida siguiente (`resolverVinculos`).
//   RN-JER-9  FALLA ABIERTA: cada ítem se aplica en un savepoint; si lanza se loguea (solo tenantId y código),
//             se arma la relectura de jerarquía y la página sigue. No toca SOAT/impuestos/logística.
//   RN-JER-10 Backfill: SONDEO automático (1 página corta desde `since_arranque`, solo lectura, fail-open) mientras
//             `jerarquia_observada_en IS NULL`; RELECTURA con cursor propio (`cursor_relectura_jerarquia`) que aplica
//             solo jerarquía, sin escribir trámites y aceptando el mismo `syncVersion`. Un fallo DENTRO de la
//             relectura no la re-arma (evita releer el feed entero cada corrida por un ítem que siempre falla).
//   RN-JER-12 Cada cambio de padre o de tipo de un tenant ya conocido deja una fila en `cambios` (sin PII). La
//             primera observación de un valor no es un cambio.
//   RN-JER-15 Al crear un cliente o cambiar su NIT se resuelve el vínculo sin esperar la lectura
//             (`resolverVinculoTrasCambioDeCliente`, tras el commit del alta/edición); falla abierta (RN-JER-9);
//             la lectura sigue resolviéndolo igual.
//   Logs: nunca NIT ni nombres; solo `tenantId`, contadores y códigos.
//
// Estados del vínculo (`estado_vinculo`) por fila, calculados en `resolverVinculos`:
//   sin_informar          el feed nunca dijo nada del padre de este tenant y no tiene padre ni cliente que avisar
//   sin_padre             el feed lo informó sin padre
//   vinculado             hijo con cliente y padre con cliente (`padre_cliente_id` resuelto)
//   hijo_sin_cliente      tenant con padre pero sin cliente vigente con su NIT (pendiente: crear el cliente)
//   padre_sin_cliente     tenant referenciado como padre sin cliente (pendiente), o hijo con cliente cuyo padre aún no lo tiene
//   profundidad_invalida  RN-JER-2
//   nit_duplicado         otro tenant ya se quedó con el mismo cliente

import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { clients, flitoCompaniaFlit2, flitoCompaniaFlit2Cambios, flitoSyncFlit2Lectura } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { clienteVigente } from '../clients/cliente-operable.js';
import { Flit2LecturaConcurrenteError } from './flit2.errors.js';
import { fuenteHabilitada } from './flito-sync-interruptor.service.js';
import type { EstadoVinculoJerarquia } from '@operaciones/shared-types';
import type { Flit2SyncPort, ItemFlit2, JerarquiaFlit2, PaginaFlit2, PosicionLectura } from './flit2-sync.port.js';

const log = loggerFor('flito-sync-flit2');

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type FilaMirror = typeof flitoCompaniaFlit2.$inferSelect;

const FILA = 1;
/** Ítems de la página del sondeo: un solo GET corto (RN-JER-10). */
export const PAGE_SIZE_SONDEO = 25;

/** Estado de una aplicación por página: memo de tenants ya escritos, contadores y si el feed trajo las claves. */
export interface ContextoJerarquia {
  /** Huellas de lo ya aplicado en esta página: evita repetir el mismo tenant (cientos de trámites por gestora). */
  memo: Set<string>;
  aplicadas: number;
  fallos: number;
  /** Algún ítem no eliminado trajo las claves de v3.5. */
  vioClaves: boolean;
  /** Dentro de una relectura un fallo no la re-arma (RN-JER-10). */
  relectura: boolean;
}

export const nuevoContextoJerarquia = (relectura = false): ContextoJerarquia => (
  { memo: new Set(), aplicadas: 0, fallos: 0, vioClaves: false, relectura }
);

/** Texto que no cabe en su columna se descarta a null (truncar cambia el dato; mismo criterio que el resto del sync). */
const cabe = (v: string | null, max: number): string | null => (v !== null && v.length <= max ? v : null);

/** Marca la relectura de jerarquía como pendiente (y observada) sin pisar lo ya marcado. */
async function armarRelectura(tx: Tx, ahora: Date): Promise<void> {
  const iso = ahora.toISOString();
  await tx.update(flitoSyncFlit2Lectura).set({
    jerarquiaObservadaEn: sql`COALESCE(${flitoSyncFlit2Lectura.jerarquiaObservadaEn}, ${iso}::timestamptz)`,
    jerarquiaPendienteDesde: sql`COALESCE(${flitoSyncFlit2Lectura.jerarquiaPendienteDesde}, ${iso}::timestamptz)`,
  }).where(eq(flitoSyncFlit2Lectura.id, FILA));
}

/**
 * Primera vez que el feed trae las claves (RN-JER-10): fija `jerarquia_observada_en` + `jerarquia_pendiente_desde`
 * y apaga el sondeo. Solo escribe si aún no estaba observada; devuelve si lo hizo. Lo llama la lectura normal
 * dentro de la transacción de su página (si la página se revierte, esto también).
 */
export async function marcarJerarquiaObservada(ejecutor: Tx | typeof db, ahora: Date): Promise<boolean> {
  const filas = await ejecutor.update(flitoSyncFlit2Lectura)
    .set({ jerarquiaObservadaEn: ahora, jerarquiaPendienteDesde: ahora })
    .where(and(eq(flitoSyncFlit2Lectura.id, FILA), isNull(flitoSyncFlit2Lectura.jerarquiaObservadaEn)))
    .returning({ id: flitoSyncFlit2Lectura.id });
  return filas.length > 0;
}

async function escribirTenant(tx: Tx, g: JerarquiaFlit2, ahora: Date, ctx: ContextoJerarquia): Promise<void> {
  const [previo] = await tx.select().from(flitoCompaniaFlit2).where(eq(flitoCompaniaFlit2.tenantId, g.tenantId)).limit(1);
  // Lo que el feed no dice no pisa lo guardado (un tenant no pierde su NIT, nombre ni tipo).
  const nit = cabe(g.nit, 30) ?? previo?.nit ?? null;
  const nombre = cabe(g.nombre, 200) ?? previo?.nombre ?? null;
  const tipo = cabe(g.tipo, 30) ?? previo?.tipo ?? null;
  // Un tenant no puede ser su propio padre (CHECK): se trata como sin padre.
  const padre = g.parentTenantId === g.tenantId ? null : g.parentTenantId;
  const parentTenantId = g.padreInformado ? padre : previo?.parentTenantId ?? null;
  const parentNit = g.padreInformado ? (padre ? cabe(g.parentNit, 30) : null) : previo?.parentNit ?? null;
  const informada = previo?.jerarquiaInformada === true || g.padreInformado;

  if (!previo) {
    await tx.insert(flitoCompaniaFlit2).values({
      tenantId: g.tenantId, nit, nombre, tipo, parentTenantId, parentNit, jerarquiaInformada: informada,
      observadoEn: ahora, actualizadoEn: ahora,
    }).onConflictDoNothing();
    ctx.aplicadas += 1;
    return;
  }
  const cambio = previo.nit !== nit || previo.nombre !== nombre || previo.tipo !== tipo
    || previo.parentTenantId !== parentTenantId || previo.parentNit !== parentNit || previo.jerarquiaInformada !== informada;
  if (!cambio) return; // RN-JER-4: el mismo estado dos veces no escribe nada
  await tx.update(flitoCompaniaFlit2)
    .set({ nit, nombre, tipo, parentTenantId, parentNit, jerarquiaInformada: informada, actualizadoEn: ahora })
    .where(eq(flitoCompaniaFlit2.tenantId, g.tenantId));
  // RN-JER-12: solo cambia lo que ya se conocía (la primera observación no es un cambio).
  if (previo.jerarquiaInformada && g.padreInformado && previo.parentTenantId !== parentTenantId) {
    await tx.insert(flitoCompaniaFlit2Cambios).values({
      tenantId: g.tenantId, campo: 'padre', anterior: previo.parentTenantId, nuevo: parentTenantId, observadoEn: ahora,
    });
  }
  if (previo.tipo !== null && previo.tipo !== tipo) {
    await tx.insert(flitoCompaniaFlit2Cambios).values({
      tenantId: g.tenantId, campo: 'tipo', anterior: previo.tipo, nuevo: tipo, observadoEn: ahora,
    });
  }
  ctx.aplicadas += 1;
}

/**
 * Fila «stub» del padre mencionado: si aún no existe se crea con el NIT que dijo el hijo; mientras siga siendo
 * stub (sin nombre, sin tipo, nunca informada) se actualiza su NIT, para que un cambio de NIT del padre llegue
 * aunque el padre no tenga trámites propios.
 */
async function escribirStubDelPadre(tx: Tx, g: JerarquiaFlit2, ahora: Date, ctx: ContextoJerarquia): Promise<void> {
  const padreId = g.parentTenantId;
  if (!g.padreInformado || !padreId || padreId === g.tenantId) return;
  const parentNit = cabe(g.parentNit, 30);
  const [p] = await tx.select().from(flitoCompaniaFlit2).where(eq(flitoCompaniaFlit2.tenantId, padreId)).limit(1);
  if (!p) {
    await tx.insert(flitoCompaniaFlit2).values({ tenantId: padreId, nit: parentNit, jerarquiaInformada: false, observadoEn: ahora, actualizadoEn: ahora })
      .onConflictDoNothing();
    ctx.aplicadas += 1;
  } else if (p.nombre === null && p.tipo === null && !p.jerarquiaInformada && parentNit !== null && p.nit !== parentNit) {
    await tx.update(flitoCompaniaFlit2).set({ nit: parentNit, actualizadoEn: ahora }).where(eq(flitoCompaniaFlit2.tenantId, padreId));
    ctx.aplicadas += 1;
  }
}

/**
 * Registra la jerarquía de UN ítem no eliminado (RN-JER-9: fail-open). Corre en un savepoint dentro de la
 * transacción de la página: si lanza, se deshace solo lo suyo, se loguea y (fuera de una relectura) se arma la
 * relectura. NUNCA lanza. Sin las claves de v3.5 (`companiaGestora` null) no hace nada (RN-JER-3).
 */
export async function registrarJerarquia(tx: Tx, it: ItemFlit2, ctx: ContextoJerarquia, ahora: Date): Promise<void> {
  const g = it.companiaGestora;
  if (it.eliminado || !g) return;
  ctx.vioClaves = true;
  const huella = JSON.stringify([g.tenantId, g.nit, g.nombre, g.tipo, g.padreInformado, g.parentTenantId, g.parentNit]);
  if (ctx.memo.has(huella)) return;
  ctx.memo.add(huella);
  try {
    await tx.transaction(async (sp) => {
      await escribirTenant(sp, g, ahora, ctx);
      await escribirStubDelPadre(sp, g, ahora, ctx);
    });
  } catch (e) {
    ctx.fallos += 1;
    log.warn({ tenantId: g.tenantId, err: e instanceof Error ? e.name : typeof e }, 'jerarquía de FLIT 2: no se pudo aplicar un tenant; la página sigue y se arma la relectura');
    if (!ctx.relectura) {
      try { await armarRelectura(tx, ahora); } catch (e2) {
        log.error({ err: e2 instanceof Error ? e2.name : typeof e2 }, 'jerarquía de FLIT 2: no se pudo armar la relectura');
      }
    }
  }
}

// ── Resolución de vínculos (RN-JER-2, RN-JER-5, RN-JER-6) ─────────────────────────────────────────────────

export interface ResultadoVinculos {
  filas: number;
  cambiadas: number;
}

export interface ClienteVigenteNit {
  id: number;
  document: string | null;
  sucursal: number;
}

export interface CambioVinculo {
  tenantId: string;
  clienteId: number | null;
  padreClienteId: number | null;
  estado: EstadoVinculoJerarquia;
  /** El cliente de la fila cambia (hay que soltarlo antes por el único parcial). */
  mueveCliente: boolean;
}

/**
 * Función PURA de la resolución: dado el espejo y los clientes vigentes con esos NIT, devuelve solo las filas que
 * cambian (`cliente_id`, `padre_cliente_id` o `estado_vinculo`). Sin BD, para probar los siete estados.
 */
export function calcularVinculos(filas: FilaMirror[], vigentes: ClienteVigenteNit[]): CambioVinculo[] {
  // Desempate determinista (varias sucursales del mismo NIT): `branch_office, id`.
  const clientePorNit = new Map<string, number>();
  for (const c of [...vigentes].sort((a, b) => a.sucursal - b.sucursal || a.id - b.id)) {
    if (c.document !== null && !clientePorNit.has(c.document)) clientePorNit.set(c.document, c.id);
  }
  const porTenant = new Map(filas.map((f) => [f.tenantId, f]));
  const candidato = new Map<string, number | null>(filas.map((f) => [f.tenantId, f.nit ? clientePorNit.get(f.nit) ?? null : null]));

  // nit_duplicado: dos tenants al mismo cliente → se queda el que ya lo tenía, o el de menor tenantId.
  const grupos = new Map<number, FilaMirror[]>();
  for (const f of filas) {
    const cid = candidato.get(f.tenantId);
    if (cid) grupos.set(cid, [...(grupos.get(cid) ?? []), f]);
  }
  const perdedores = new Set<string>();
  for (const [cid, g] of grupos) {
    if (g.length < 2) continue;
    const ganador = g.find((f) => f.clienteId === cid) ?? [...g].sort((a, b) => a.tenantId.localeCompare(b.tenantId))[0];
    for (const f of g) if (f !== ganador) perdedores.add(f.tenantId);
  }
  const clienteDe = (f: FilaMirror): number | null => (perdedores.has(f.tenantId) ? null : candidato.get(f.tenantId) ?? null);

  const padreDe = (f: FilaMirror): FilaMirror | undefined => {
    if (!f.parentTenantId) return undefined;
    return porTenant.get(f.parentTenantId)
      ?? (f.parentNit ? filas.find((x) => x.tenantId !== f.tenantId && x.nit === f.parentNit) : undefined);
  };
  const referenciados = new Set(filas.map((f) => f.parentTenantId).filter((x): x is string => x !== null));
  // RN-JER-2: un tenant con padre cuyo padre también tiene padre. Los dos extremos quedan sin vínculo.
  const invalidos = new Set<string>();
  for (const f of filas) {
    const p = padreDe(f);
    if (p?.parentTenantId) {
      invalidos.add(f.tenantId); invalidos.add(p.tenantId);
      log.warn({ tenantId: f.tenantId, padreTenantId: p.tenantId }, 'jerarquía de FLIT 2: profundidad mayor a 2; no se vincula');
    }
  }

  const cambios: CambioVinculo[] = [];
  for (const f of filas) {
    const clienteId = clienteDe(f);
    let padreClienteId: number | null = null;
    let estado: EstadoVinculoJerarquia;
    if (perdedores.has(f.tenantId)) estado = 'nit_duplicado';
    else if (invalidos.has(f.tenantId)) estado = 'profundidad_invalida';
    else if (f.parentTenantId) {
      const p = padreDe(f);
      const pcid = p ? clienteDe(p) : null;
      if (!clienteId) estado = 'hijo_sin_cliente';
      else if (pcid && pcid !== clienteId) { estado = 'vinculado'; padreClienteId = pcid; } else estado = 'padre_sin_cliente';
    } else if (!clienteId && referenciados.has(f.tenantId)) estado = 'padre_sin_cliente';
    else estado = f.jerarquiaInformada ? 'sin_padre' : 'sin_informar';
    if (f.clienteId !== clienteId || f.padreClienteId !== padreClienteId || f.estadoVinculo !== estado) {
      cambios.push({ tenantId: f.tenantId, clienteId, padreClienteId, estado, mueveCliente: f.clienteId !== clienteId });
    }
  }
  return cambios;
}

/**
 * Cruza el espejo con `clients` por NIT exacto, solo vigentes, y recalcula `cliente_id`, `padre_cliente_id` y
 * `estado_vinculo` de TODAS las filas (decenas o cientos; la lógica está en `calcularVinculos`). Idempotente: solo
 * escribe lo que cambia. Dos fases para no chocar con el único parcial por `cliente_id` cuando un cliente cambia de
 * tenant. Lanza si la BD falla (quien llama la trata como fail-open).
 */
export async function resolverVinculos(ejecutor: Tx | typeof db = db): Promise<ResultadoVinculos> {
  return ejecutor.transaction(async (tx) => {
    const filas = await tx.select().from(flitoCompaniaFlit2);
    if (filas.length === 0) return { filas: 0, cambiadas: 0 };
    const nits = [...new Set(filas.map((f) => f.nit).filter((n): n is string => n !== null))];
    const vigentes = nits.length === 0 ? [] : await tx.select({ id: clients.id, document: clients.document, sucursal: clients.branchOffice })
      .from(clients).where(and(clienteVigente(), inArray(clients.document, nits)));
    const cambios = calcularVinculos(filas, vigentes);
    if (cambios.length === 0) return { filas: filas.length, cambiadas: 0 };

    const ahora = new Date();
    // Fase A: soltar el cliente de quien lo cambia (el único parcial no admite dos tenants con el mismo cliente, ni un instante).
    const sueltos = cambios.filter((c) => c.mueveCliente).map((c) => c.tenantId);
    if (sueltos.length > 0) {
      await tx.update(flitoCompaniaFlit2).set({ clienteId: null, padreClienteId: null }).where(inArray(flitoCompaniaFlit2.tenantId, sueltos));
    }
    for (const c of cambios) {
      await tx.update(flitoCompaniaFlit2)
        .set({ clienteId: c.clienteId, padreClienteId: c.padreClienteId, estadoVinculo: c.estado, actualizadoEn: ahora })
        .where(eq(flitoCompaniaFlit2.tenantId, c.tenantId));
    }
    return { filas: filas.length, cambiadas: cambios.length };
  });
}

/**
 * RN-JER-15. La llaman las rutas de `clients` DESPUÉS de confirmar el alta o el cambio de NIT de un cliente (nunca
 * dentro de su transacción): recalcula el vínculo de concesión sin esperar el cierre de la siguiente lectura de FLIT 2.
 * FALLA ABIERTA (RN-JER-9): NUNCA lanza; si algo falla solo se loguea el nombre del error (sin NIT, nombre ni
 * documento) y la lectura lo resolverá en su corrida.
 */
export async function resolverVinculoTrasCambioDeCliente(ejecutor: Tx | typeof db = db): Promise<void> {
  try {
    await resolverVinculos(ejecutor);
  } catch (e) {
    log.warn({ error: e instanceof Error ? e.name : 'desconocido' }, 'jerarquía de FLIT 2: no se resolvió el vínculo tras el cambio de un cliente; lo resolverá la lectura');
  }
}

// ── Sondeo y relectura (RN-JER-10) ────────────────────────────────────────────────────────────────────────

export interface OpcionesTrabajoJerarquia {
  port: Flit2SyncPort;
  /** Pide una página con las esperas del 429 (RN-11) y su cuenta de tiempo. Solo la usa la relectura. */
  leerPagina: (pos: PosicionLectura, pageSize: number) => Promise<PaginaFlit2>;
  pageSize: number;
  maxPaginas: number;
  restanteMs: () => number;
  inicio: Date;
}

/**
 * Sondeo automático del backfill. Solo si `jerarquia_observada_en IS NULL`: 1 página corta desde `since_arranque`
 * (un solo GET, sin esperar `Retry-After`), SIN aplicar nada; si algún ítem no eliminado trae las claves de v3.5 fija
 * `jerarquia_observada_en` + `jerarquia_pendiente_desde` y se apaga. No toca `cursor`, `cursor_relectura`,
 * `ultima_exitosa_en`, `ultimo_error_codigo` ni `atrasada`. Fail-open: feed vacío, 429, error o timeout → reintenta
 * la corrida siguiente. NUNCA lanza. Devuelve si detectó v3.5.
 */
export async function sondearJerarquia(op: Pick<OpcionesTrabajoJerarquia, 'port' | 'restanteMs' | 'inicio'>): Promise<boolean> {
  try {
    const [fila] = await db.select().from(flitoSyncFlit2Lectura).where(eq(flitoSyncFlit2Lectura.id, FILA)).limit(1);
    if (!fila || fila.jerarquiaObservadaEn || !fila.sinceArranque) return false;
    if (op.restanteMs() <= 0 || !(await fuenteHabilitada('flit2'))) return false;
    const pagina = await op.port.leerPagina({ since: fila.sinceArranque }, PAGE_SIZE_SONDEO);
    if (!pagina.items.some((it) => !it.eliminado && it.companiaGestora)) return false;
    const marcada = await marcarJerarquiaObservada(db, op.inicio);
    if (marcada) log.info('jerarquía de FLIT 2: el feed ya trae las claves (v3.5); se arma el backfill');
    return marcada;
  } catch (e) {
    log.warn({ err: e instanceof Error ? e.name : typeof e }, 'sondeo de jerarquía de FLIT 2 sin resultado; se reintenta en la corrida siguiente');
    return false;
  }
}

export interface ResultadoRelecturaJerarquia {
  paginas: number;
  aplicadas: number;
  fallos: number;
  terminada: boolean;
}

/**
 * Relectura de jerarquía. Con `jerarquia_pendiente_desde` armada recorre el feed desde `since_arranque` (cursor propio
 * `cursor_relectura_jerarquia`) aplicando SOLO jerarquía: no escribe trámites, no mira `syncVersion` (acepta el
 * mismo) y no depende del scope PII. No lanza: si se corta (tope, 429, error) deja el cursor y la corrida
 * siguiente la retoma. Al terminar limpia `jerarquia_pendiente_desde` y el cursor. null = no había nada pendiente.
 */
export async function releerJerarquia(op: OpcionesTrabajoJerarquia): Promise<ResultadoRelecturaJerarquia | null> {
  const res: ResultadoRelecturaJerarquia = { paginas: 0, aplicadas: 0, fallos: 0, terminada: false };
  try {
    const [fila] = await db.select().from(flitoSyncFlit2Lectura).where(eq(flitoSyncFlit2Lectura.id, FILA)).limit(1);
    if (!fila?.jerarquiaPendienteDesde) return null;
    let esperado: string | null = fila.cursorRelecturaJerarquia;
    let pos: PosicionLectura | null = esperado ? { cursor: esperado } : fila.sinceArranque ? { since: fila.sinceArranque } : null;
    if (!pos) return null;

    while (res.paginas < op.maxPaginas) {
      if (!(await fuenteHabilitada('flit2'))) break; // RN-25
      const pagina = await op.leerPagina(pos, op.pageSize);
      const ctx = nuevoContextoJerarquia(true);
      const guarda = esperado;
      await db.transaction(async (tx) => {
        for (const it of pagina.items) await registrarJerarquia(tx, it, ctx, op.inicio);
        const movidas = await tx.update(flitoSyncFlit2Lectura)
          .set(pagina.hasMore
            ? { cursorRelecturaJerarquia: pagina.nextCursor }
            : { cursorRelecturaJerarquia: null, jerarquiaPendienteDesde: null })
          .where(and(
            eq(flitoSyncFlit2Lectura.id, FILA),
            sql`${flitoSyncFlit2Lectura.cursorRelecturaJerarquia} IS NOT DISTINCT FROM ${guarda}`,
          ))
          .returning({ id: flitoSyncFlit2Lectura.id });
        if (movidas.length === 0) throw new Flit2LecturaConcurrenteError();
      });
      res.paginas += 1; res.aplicadas += ctx.aplicadas; res.fallos += ctx.fallos;
      if (!pagina.hasMore) { res.terminada = true; break; }
      esperado = pagina.nextCursor;
      pos = { cursor: pagina.nextCursor };
      if (op.restanteMs() <= 0) break;
    }
    log.info({ ...res }, 'relectura de jerarquía de FLIT 2');
  } catch (e) {
    log.warn({ err: e instanceof Error ? e.name : typeof e, paginas: res.paginas }, 'relectura de jerarquía de FLIT 2 interrumpida: la siguiente corrida la retoma');
  }
  return res;
}

/**
 * Cierre de la corrida (bajo el mismo candado): sondeo → relectura → resolución de vínculos. `alDia` = la lectura
 * normal terminó sin `hasMore` ni corte (RN-10/RN-25): solo entonces se pide feed. La resolución corre siempre
 * (es solo BD y, sin filas, no hace nada). NUNCA lanza: un fallo de jerarquía no cambia el resultado de la lectura.
 */
export async function cerrarJerarquiaDeLaCorrida(op: OpcionesTrabajoJerarquia, alDia: boolean): Promise<void> {
  if (alDia && op.restanteMs() > 0) await sondearJerarquia(op);
  if (alDia && op.restanteMs() > 0) await releerJerarquia(op);
  try {
    const r = await resolverVinculos();
    if (r.cambiadas > 0) log.info({ ...r }, 'vínculos de jerarquía de FLIT 2 resueltos');
  } catch (e) {
    log.warn({ err: e instanceof Error ? e.name : typeof e }, 'no se pudieron resolver los vínculos de jerarquía de FLIT 2; se reintenta en la corrida siguiente');
  }
}
