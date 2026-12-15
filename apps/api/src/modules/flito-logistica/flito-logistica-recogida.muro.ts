// Épica #15055, B2 (ADR-0064) — El muro de la cuenta de logística: qué trámites Entregado y Aprobado entran a la cuenta, y
// «Agregar a la cuenta» / «Quitar de la cuenta» por trámite. Contrato: `@operaciones/shared-types`
// (`flito-logistica-recogida.ts`). La ruta (`flito-logistica-recogida.routes.ts`) valida, traduce los errores y audita.
//
//   · «En la cuenta» se DERIVA al leer, con los predicados de `flito-logistica.elegibilidad.ts` (los mismos de «Hoy»).
//   · Agregar CREA la excepción de logística del trámite (`flito_excepciones_autogestion`): es la misma que se crea en
//     Trámites y la que cobra la liquidación. Quitar la revoca, sea cual sea la pantalla que la creó.
//   · Con la compañía apagada, un trámite ya liquidado se agrega y se quita igual, con aviso: la liquidación sellada no
//     cambia sola (`avisoLiquidado`).
//   · Agregar no elige ni materializa documentos (§Reglas 6): el trámite entra a «Hoy» con los del catálogo por defecto.
//
// PII (regla 14): la placa llega en el cuerpo y sale en la respuesta; ni en logs ni en la auditoría. Sin datos del titular.
import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import {
  MOTIVOS_NO_AGREGABLE, POR_PAGINA_MURO,
  type AgregarACuentaDto, type EnCuentaDto, type EstadoFlitCuenta, type FilaMuroCuentaDto, type FiltroMuroCuenta,
  type MotivoNoAgregable, type MotivoNoEntra, type MuroCuentaDto, type QuitarDeCuentaDto, type VentanaMuroDias,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoExcepcionesAutogestion, flitoTramites, users, vehicles } from '../../db/schema.js';
import { exigirTramiteVivo, TRAMITE_VIVO } from '../../shared/tramite-vigente.js';
import { relojBogota } from '../../shared/utils/reloj-bogota.js';
import {
  CONCEPTO_EXCEPCION, ExcepcionError, insertarExcepcionLogistica, LogisticaConViajesError, LogisticaEnRecogidaError, revocar,
} from '../flito-excepciones/flito-excepciones.service.js';
import { liquidacionDe } from '../flito-liquidacion/flito-liquidacion.service.js';
import { excepcionLogisticaViva } from '../flito-liquidacion/gestiona-logistica.js';
import { estadoPoolSql } from './flito-logistica.aprobado.js';
import type { DbOrTx, LogisticaCtx } from './flito-logistica.base.js';
import { fechaEstadoSql, motivoNoEntraSql, reglaCompaniaSql } from './flito-logistica.elegibilidad.js';
import { dePlaca } from './flito-logistica.escaneo.js';
import { ConViajesAdicionalesError, EnRecogidaError, NoAgregableError, NoAgregadaError, SinTramiteError, VariosTramitesError } from './flito-logistica-recogida.errors.js';

/** `BuscarMuroCuentaCuerpo` ya validado, con sus defectos puestos. Con `placa` (normalizada) la ventana se ignora. */
export interface CriteriosMuro {
  filtro: FiltroMuroCuenta;
  ventanaDias: VentanaMuroDias;
  placa?: string;
  pagina: number;
}

/** El motivo que queda en la excepción y en su auditoría (Q5: el operador no lo escribe). */
const MOTIVO_AGREGAR = 'Agregada desde el muro de la cuenta (Logística)';
const MOTIVO_QUITAR = 'Quitada desde el muro de la cuenta (Logística)';

const T = flitoTramites;
const X = flitoExcepcionesAutogestion;

/** El universo del muro: trámites vivos, no retenidos, Entregado o Aprobado. También los que no entran. */
const enElMuro = (): SQL => and(estadoPoolSql, TRAMITE_VIVO())!;
const enEstado = (e: EstadoFlitCuenta): SQL => sql`lower(${T.flitEstado}) = ${e}`;
const entra = (): SQL => sql`(${motivoNoEntraSql()}) IS NULL`;
const noEntra = (): SQL => sql`(${motivoNoEntraSql()}) IS NOT NULL`;

const CONDICION_DE: Readonly<Record<FiltroMuroCuenta, () => SQL | undefined>> = {
  todos: () => undefined,
  entregados: () => enEstado('entregado'),
  aprobados: () => enEstado('aprobado'),
  no_entran: noEntra,
  ya_entran: entra,
};
const CIFRA_DE: Readonly<Record<FiltroMuroCuenta, keyof MuroCuentaDto['cifras']>> = {
  todos: 'todos', entregados: 'entregados', aprobados: 'aprobados', no_entran: 'noEntran', ya_entran: 'yaEntran',
};

/** La lectura del muro. El índice parcial deja como mucho una excepción viva por trámite: el JOIN no multiplica filas. */
const leerMuro = (exec: DbOrTx) => exec.select({
  tramiteId: T.id, idFlit: T.idFlit, placa: vehicles.plate, tipoTramite: T.tipoTramite,
  estadoFlit: sql<EstadoFlitCuenta>`lower(${T.flitEstado})`,
  fechaEstado: sql<Date>`${fechaEstadoSql()}`.mapWith(T.createdAt),
  companiaId: T.companiaId, companiaNombre: clients.name, autogestionable: clients.logisticaAutogestionable,
  proveedorId: clients.flitoProveedorLogisticaId,
  motivo: motivoNoEntraSql(), porRegla: sql<boolean>`(${reglaCompaniaSql()} IS TRUE)`,
  agregadaEn: X.createdAt, agregadaPor: users.name,
}).from(T)
  .innerJoin(vehicles, eq(vehicles.id, T.vehiculoId))
  .leftJoin(clients, eq(clients.id, T.companiaId))
  .leftJoin(X, excepcionLogisticaViva())
  .leftJoin(users, eq(users.id, X.creadoPorId));
type FilaLeida = Awaited<ReturnType<ReturnType<typeof leerMuro>['where']>>[number];

function enCuentaDe(f: FilaLeida): EnCuentaDto {
  if (f.motivo !== null) return { entra: false, motivo: f.motivo };
  // `agregada` solo si la regla de la compañía no basta: si la compañía se enciende después, la fila pasa a `regla`.
  if (f.porRegla || f.agregadaEn === null) return { entra: true, via: 'regla' };
  return { entra: true, via: 'agregada', agregadaEn: f.agregadaEn.toISOString(), agregadaPorNombre: f.agregadaPor ?? '' };
}

function aFila(f: FilaLeida): FilaMuroCuentaDto {
  return {
    tramiteId: f.tramiteId, idFlit: f.idFlit, placa: f.placa, tipoTramite: f.tipoTramite, estadoFlit: f.estadoFlit,
    fechaEstado: f.fechaEstado.toISOString(), companiaId: f.companiaId, companiaNombre: f.companiaNombre,
    logistica: f.autogestionable === null ? null : f.autogestionable ? 'apagada' : 'prendida',
    enCuenta: enCuentaDe(f),
    // Contract-first (PR 2): campos del ADR; la proyección real (batch + bloqueo) va en el bloque API.
    viajesAdicionales: null,
    viajeBloqueado: null,
  };
}

const esNoAgregable = (m: MotivoNoEntra): m is MotivoNoAgregable => (MOTIVOS_NO_AGREGABLE as readonly MotivoNoEntra[]).includes(m);
const esAgregable = (f: FilaLeida): boolean => f.motivo !== null && !esNoAgregable(f.motivo);

/** Una página del muro, con las cifras de las pastillas. Sin alcance por enlace: la ruta solo deja pasar a usuarios sin enlace. */
export async function muroCuenta(criterios: CriteriosMuro, o: { ahora?: Date } = {}): Promise<MuroCuentaDto> {
  const ahora = o.ahora ?? new Date();
  const { filtro, placa, pagina } = criterios;
  const hasta = relojBogota(ahora).dia;
  const desde = relojBogota(new Date(ahora.getTime() - criterios.ventanaDias * 86_400_000)).dia;
  // La ventana empieza a las 00:00 de Bogotá del primer día. Buscar una placa no debe fallar por antigua: sin ventana.
  const base = and(enElMuro(), placa !== undefined
    ? dePlaca(placa)
    : sql`${fechaEstadoSql()} >= (${desde}::date::timestamp AT TIME ZONE 'America/Bogota')`)!;

  const cuantos = (c: SQL) => sql<number>`(count(*) FILTER (WHERE ${c}))::int`;
  const [cifras] = await db.select({
    todos: sql<number>`count(*)::int`, entregados: cuantos(enEstado('entregado')), aprobados: cuantos(enEstado('aprobado')),
    noEntran: cuantos(noEntra()), yaEntran: cuantos(entra()),
  }).from(T).innerJoin(vehicles, eq(vehicles.id, T.vehiculoId)).leftJoin(clients, eq(clients.id, T.companiaId)).where(base);
  const filas = await leerMuro(db).where(and(base, CONDICION_DE[filtro]()))
    .orderBy(desc(fechaEstadoSql()), asc(T.id)).limit(POR_PAGINA_MURO).offset((pagina - 1) * POR_PAGINA_MURO);

  return {
    generadoEn: ahora.toISOString(), ventana: placa !== undefined ? null : { desde, hasta },
    cifras: cifras!, filas: filas.map(aFila), total: cifras![CIFRA_DE[filtro]], pagina, porPagina: POR_PAGINA_MURO,
  };
}

/**
 * El trámite tiene una liquidación vigente (sellada o facturada; reversarla la borra, `liquidacionDe`) que ya no corresponde
 * a lo que se acaba de hacer: se agregó y no cobró la logística, o se quitó y sí la cobró. Solo con la logística de la
 * compañía apagada: prendida, el cobro no depende del agregado. «Cobró» es el valor SELLADO mayor que cero (nulo = no se
 * gestionaba; cero = nada que cobrar), sin recalcular. Se lee con la transacción ya confirmada.
 */
async function avisoLiquidado(fila: FilaMuroCuentaDto, accion: 'agregar' | 'quitar'): Promise<{ avisoLiquidado?: true }> {
  if (fila.logistica !== 'apagada') return {};
  const liquidacion = await liquidacionDe(fila.tramiteId);
  if (!liquidacion) return {};
  const cobroLogistica = (liquidacion.logistica.valor ?? 0) > 0;
  return cobroLogistica === (accion === 'quitar') ? { avisoLiquidado: true } : {};
}

/**
 * Agrega a la cuenta el trámite de esa placa (normalizada), sin ventana de días. Lanza `SinTramiteError`,
 * `VariosTramitesError` (varios agregables y sin `tramiteId`) y `NoAgregableError`.
 *
 * Idempotente por el índice parcial de la excepción: un doble clic responde `ya_entra`. Bloqueos, en este orden: el
 * trámite (`exigirTramiteVivo`, `FOR SHARE`) y su compañía (`FOR SHARE`, la regla «cliente antes que licencias»). Con los
 * dos tomados la fila se relee: si la compañía se encendió entre tanto, ya entra por la regla y no hay nada que crear.
 */
export async function agregarACuenta(placa: string, tramiteId: string | undefined, ctx: LogisticaCtx): Promise<AgregarACuentaDto> {
  const r = await db.transaction(async (tx): Promise<AgregarACuentaDto> => {
    const filas = await leerMuro(tx)
      .where(and(enElMuro(), dePlaca(placa), tramiteId !== undefined ? eq(T.id, tramiteId) : undefined))
      .orderBy(desc(fechaEstadoSql()), asc(T.id));
    if (!filas.length) throw new SinTramiteError();
    const agregables = filas.filter(esAgregable);
    if (agregables.length > 1) throw new VariosTramitesError(agregables.map(aFila));
    const elegida = agregables[0];
    if (!elegida) return sinNadaQueAgregar(filas);

    await exigirTramiteVivo(tx, elegida.tramiteId);
    await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, elegida.companiaId!)).for('share');
    const releer = async () => (await leerMuro(tx).where(and(enElMuro(), eq(T.id, elegida.tramiteId))))[0];
    const vigente = await releer();
    if (!vigente) throw new SinTramiteError();
    if (!esAgregable(vigente)) return sinNadaQueAgregar([vigente]);

    const creada = await insertarExcepcionLogistica(tx, { tramiteId: vigente.tramiteId, idFlit: vigente.idFlit, motivo: MOTIVO_AGREGAR }, ctx);
    const fila = aFila((await releer())!);
    if (!creada) return { resultado: 'ya_entra', fila };
    return { resultado: 'agregada', fila, ...(vigente.proveedorId === null ? { avisoSinProveedor: true as const } : {}) };
  });
  return r.resultado === 'agregada' ? { ...r, ...await avisoLiquidado(r.fila, 'agregar') } : r;
}

/** Ningún trámite de la lista se puede agregar: si alguno ya entra, `ya_entra`; si no, `NoAgregableError` con su motivo. */
function sinNadaQueAgregar(filas: readonly FilaLeida[]): AgregarACuentaDto {
  const dentro = filas.find((f) => f.motivo === null);
  if (dentro) return { resultado: 'ya_entra', fila: aFila(dentro) };
  throw new NoAgregableError(filas[0]!.motivo as MotivoNoAgregable);
}

/**
 * Revoca el agregado vivo del trámite (también el que se creó desde Trámites: es la misma excepción). Lanza
 * `NoAgregadaError` si la fila no está `agregada`, `EnRecogidaError` si sus documentos ya salieron a recogida y, después,
 * `ConViajesAdicionalesError` si tiene viajes adicionales (ADR-0065, R22).
 */
export async function quitarDeCuenta(tramiteId: string, ctx: LogisticaCtx): Promise<QuitarDeCuentaDto> {
  const [previa] = await leerMuro(db).where(and(enElMuro(), eq(T.id, tramiteId)));
  const enCuenta = previa && enCuentaDe(previa);
  if (!enCuenta?.entra || enCuenta.via !== 'agregada') throw new NoAgregadaError();
  try {
    await revocar(tramiteId, CONCEPTO_EXCEPCION.LOGISTICA, MOTIVO_QUITAR, ctx);
  } catch (e) {
    if (e instanceof LogisticaEnRecogidaError) throw new EnRecogidaError();
    if (e instanceof LogisticaConViajesError) throw new ConViajesAdicionalesError(e.message);
    if (e instanceof ExcepcionError && e.status === 404) throw new NoAgregadaError(); // otra petición la quitó antes
    throw e;
  }
  const [leida] = await leerMuro(db).where(eq(T.id, tramiteId));
  const fila = aFila(leida!);
  return { fila, ...await avisoLiquidado(fila, 'quitar') };
}
