// Épica #14783 (ADR-0052) — ¿se puede Reemplazar / Eliminar este soporte, y qué pasa si se elimina?
//
// UNA sola verdad para el GET (bloque `cambio` de cada `SoporteVista`, `conCambio`) y para el POST (el núcleo lo
// recalcula DENTRO de la tx, tras los bloqueos, con `evaluarSoportes` sobre la `tx`). Diseño §«Regla de vivo, contexto
// y pertenencia» (tipos cambiables, `eliminable`) y §«Eliminar con cambio de estado» (efecto, advertencias, D1-D4).
//
//   · Motivo de solo consulta, en este orden: logística → Siigo → conciliación → revisión abierta → tipo no admitido.
//   · «Mismo papel» (D4): factura de SOAT; pago ≡ recibo de caja del impuesto (P-24); liquidación; derecho.
//   · `efectoEliminar`: `vuelve_a_solicitado` (sostiene un SOAT/impuesto `pagado`), `pierde_liquidacion` (única
//     liquidación de un impuesto `solicitado` liquidado), null si no sostiene nada (siempre que quede otro vigente).
//   · `ya_enviado_a_flit`: pago/caja de un impuesto `pagado` cuyo envío a FLIT ya salió (`ENVIO_SALIO`, por impuesto).
//   · `devolucionBolsa` (R5): lo da un lector inyectado (el hook del adaptador; el núcleo no importa `flito-bolsas`).
import { sql, type SQL } from 'drizzle-orm';
import {
  EstadoImpuesto, EstadoSoat, TIPOS_SOPORTE_CAMBIABLES, TipoSoporte,
  type AdvertenciaEliminar, type CambioSoporteVista, type EfectoEliminar, type MotivoNoCambiable,
  type MotivoNoEliminable, type RetiroAlReversar,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoImpuestoEnviosFlit2 } from '../../db/schema.js';
import { soporteVigenteEn } from './soporte-vigente.js';
import { claveAnteriores, contarAnteriores } from './soporte-retiro.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Lector = typeof db | Tx;

/** Registro padre de un soporte. */
export interface RegistroSoporte { tipo: 'soat' | 'impuesto' | 'derecho'; id: string }

/** Lee lo que Eliminar devolvería a la bolsa (R5). Lo aporta el adaptador del tipo; sin él, null. */
export type LectorDevolucionBolsa = (lector: Lector, registro: RegistroSoporte) => Promise<{ valor: number } | null>;

/** Papel del soporte dentro de su registro (D4: dos con el mismo papel se sustituyen entre sí). */
export type PapelSoporte = 'factura_soat' | 'pago' | 'liquidacion' | 'derecho';

export function papelDe(tipo: string): PapelSoporte | null {
  switch (tipo) {
    case TipoSoporte.FACTURA_SOAT: return 'factura_soat';
    case TipoSoporte.RECIBO_IMPUESTO: case TipoSoporte.RECIBO_CAJA_IMPUESTO: return 'pago';
    case TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA: return 'liquidacion';
    case 'derecho_tramite': return 'derecho';
    default: return null;
  }
}

/**
 * D2 / P-22: FLIT ya recibió algo de este impuesto (no tiene reversa). Por impuesto, sobre la fila del outbox.
 * B2 (`flito-impuestos.envio-cancelacion.ts`) la reutiliza: una sola definición.
 */
export const ENVIO_SALIO = (e = flitoImpuestoEnviosFlit2): SQL => sql`(
     ${e.estado} IN ('enviado', 'ya_cargado_gestor')
  OR ${e.soporteEnviadoId} IS NOT NULL
  OR ${e.adjuntoId} IS NOT NULL OR ${e.archivoFlit1Id} IS NOT NULL)`;

/** Estados del outbox que un reemplazo reabre (espejo de `REPROGRAMABLES` de `flito-impuestos.envio-flit2.service.ts`). */
const ENVIO_REPROGRAMABLE = ['enviado', 'error', 'pendiente', 'en_espera', 'sin_comprobante'];

/** Todo lo que decide la cambiabilidad de un soporte de `flito_soportes`. */
export interface FilaSoporteCambio {
  id: string;
  tipo: string;
  nombreArchivo: string;
  subidoEn: Date;
  soatId: string | null;
  impuestoId: string | null;
  derechoId: string | null;
  vigente: boolean;
  siigo: boolean;
  deConciliacion: boolean;
  enRevision: boolean;
  /** Estado del SOAT o del impuesto padre (null en derecho). */
  padreEstado: string | null;
  padreDescartado: boolean;
  liquidadoEn: Date | null;
  envioSalio: boolean;
  envioReprogramable: boolean;
}

/** Evaluación completa (el GET la proyecta a `CambioSoporteVista`; el POST la usa entera). */
export interface EvaluacionSoporte {
  fila: FilaSoporteCambio;
  registro: RegistroSoporte | null;
  motivoNoCambiable: MotivoNoCambiable | null;
  motivoNoEliminable: MotivoNoEliminable | null;
  efectoEliminar: EfectoEliminar | null;
  advertenciasEliminar: AdvertenciaEliminar[];
  /** Los vigentes con el mismo papel en el mismo registro (sin el propio), del más reciente al más antiguo. */
  otrosMismoPapel: { id: string; tipo: string; nombreArchivo: string; subidoEn: Date }[];
  quedaVigente: { id: string; tipo: string; archivo: string } | null;
  avisoReemplazo: 'se_reenvia_a_flit' | null;
}

const ES_CAMBIABLE: ReadonlySet<string> = new Set(TIPOS_SOPORTE_CAMBIABLES);
const TIPOS_SIIGO: ReadonlySet<string> = new Set([TipoSoporte.FACTURA_ELECTRONICA_PDF, TipoSoporte.FACTURA_ELECTRONICA_XML]);
const ORIGEN_SOLO_CONSULTA: Readonly<Record<string, MotivoNoCambiable>> = {
  logistica: 'logistica', factura_electronica: 'siigo', conciliacion: 'conciliacion', comprobante: 'conciliacion',
};

/** Motivo de solo consulta por el ORIGEN de la vista (lo que no vive en `flito_soportes` o entra por otra puerta). */
export const motivoPorOrigen = (origen: string): MotivoNoCambiable | null => ORIGEN_SOLO_CONSULTA[origen] ?? null;

/**
 * `tiposAdmitidos` = tipos con adaptador registrado (`tiposConAdaptador()` del núcleo). Un tipo cambiable sin adaptador
 * es `tipo_no_admitido` en el GET y en el POST (transición hasta B2-B4: falla cerrado). Sin el parámetro, solo la lista.
 */
export function motivoNoCambiableDe(f: FilaSoporteCambio, tiposAdmitidos?: ReadonlySet<string>): MotivoNoCambiable | null {
  if (f.siigo || TIPOS_SIIGO.has(f.tipo)) return 'siigo';
  if (f.deConciliacion) return 'conciliacion';
  if (f.enRevision) return 'en_revision';
  if (!ES_CAMBIABLE.has(f.tipo) || (tiposAdmitidos !== undefined && !tiposAdmitidos.has(f.tipo))) return 'tipo_no_admitido';
  return null;
}

/** El que quedaría vigente: pago/caja como `elegirComprobante` (pago más reciente, si no la caja); el resto, el más reciente. */
function elegirQueda(papel: PapelSoporte, otros: EvaluacionSoporte['otrosMismoPapel']): EvaluacionSoporte['otrosMismoPapel'][number] | null {
  if (otros.length === 0) return null;
  if (papel === 'pago') {
    return otros.find((o) => o.tipo === TipoSoporte.RECIBO_IMPUESTO) ?? otros.find((o) => o.tipo === TipoSoporte.RECIBO_CAJA_IMPUESTO) ?? null;
  }
  return otros[0]!;
}

/** Efecto de Eliminar (pura). `otros` = vigentes con el mismo papel tras el retiro. */
export function efectoDeEliminar(f: FilaSoporteCambio, otros: readonly unknown[]): EfectoEliminar | null {
  if (otros.length > 0) return null;
  const papel = papelDe(f.tipo);
  if (papel === 'factura_soat' && f.padreEstado === EstadoSoat.PAGADO) return 'vuelve_a_solicitado';
  if (papel === 'pago' && f.padreEstado === EstadoImpuesto.PAGADO) return 'vuelve_a_solicitado';
  if (papel === 'liquidacion' && f.padreEstado === EstadoImpuesto.SOLICITADO && f.liquidadoEn !== null) return 'pierde_liquidacion';
  return null;
}

/** Advertencias de Eliminar (pura). */
export function advertenciasDeEliminar(f: FilaSoporteCambio, otros: readonly unknown[]): AdvertenciaEliminar[] {
  const a: AdvertenciaEliminar[] = [];
  if (papelDe(f.tipo) === 'pago' && f.padreEstado === EstadoImpuesto.PAGADO && f.envioSalio) a.push('ya_enviado_a_flit');
  if (otros.length > 0) a.push('queda_otro_vigente');
  return a;
}

const registroDe = (f: Pick<FilaSoporteCambio, 'soatId' | 'impuestoId' | 'derechoId'>): RegistroSoporte | null =>
  f.soatId ? { tipo: 'soat', id: f.soatId } : f.impuestoId ? { tipo: 'impuesto', id: f.impuestoId }
    : f.derechoId ? { tipo: 'derecho', id: f.derechoId } : null;

const arrUuid = (xs: readonly string[]): SQL =>
  sql`ARRAY[${sql.join(xs.length ? xs.map((x) => sql`${x}`) : [sql`NULL`], sql`, `)}]::uuid[]`;

/** Lee las filas de `flito_soportes` con todo lo que decide la cambiabilidad (sin bloqueo; el núcleo bloquea antes). */
export async function leerFilasCambio(lector: Lector, ids: readonly string[]): Promise<FilaSoporteCambio[]> {
  if (ids.length === 0) return [];
  const e = flitoImpuestoEnviosFlit2;
  const filas = (await lector.execute(sql`SELECT sp.id, sp.tipo, sp.nombre_archivo, sp.subido_en, sp.soat_id, sp.impuesto_id,
      sp.derecho_id, ${soporteVigenteEn('sp')} AS vigente, (sp.siigo_factura_id IS NOT NULL) AS siigo,
      (sp.conciliacion_boleta_id IS NOT NULL
        OR EXISTS (SELECT 1 FROM flito_comprobantes c WHERE c.soporte_id = sp.id OR c.soporte_aplicado_id = sp.id)
        OR EXISTS (SELECT 1 FROM flito_organismo_pagos op WHERE op.soporte_id = sp.id)
        OR EXISTS (SELECT 1 FROM flito_bolsas_unicas_movimientos bm WHERE bm.soporte_id = sp.id)) AS de_conciliacion,
      EXISTS (SELECT 1 FROM flito_revisiones r WHERE r.soporte_id = sp.id AND r.resuelto = false) AS en_revision,
      COALESCE(s.estado::text, i.estado::text) AS padre_estado, i.liquidado_en,
      COALESCE(${e.id} IS NOT NULL AND ${ENVIO_SALIO(e)}, false) AS envio_salio,
      COALESCE(${e.estado} IN (${sql.join(ENVIO_REPROGRAMABLE.map((x) => sql`${x}`), sql`, `)}), false) AS envio_reprogramable
    FROM flito_soportes sp
    LEFT JOIN flito_soat s ON s.id = sp.soat_id
    LEFT JOIN flito_impuestos i ON i.id = sp.impuesto_id
    LEFT JOIN ${e} ON ${e.impuestoId} = sp.impuesto_id
   WHERE sp.id = ANY(${arrUuid(ids)})`)) as unknown as Record<string, unknown>[];
  return filas.map((r) => ({
    id: String(r.id), tipo: String(r.tipo), nombreArchivo: String(r.nombre_archivo), subidoEn: new Date(r.subido_en as string),
    soatId: (r.soat_id as string | null) ?? null, impuestoId: (r.impuesto_id as string | null) ?? null,
    derechoId: (r.derecho_id as string | null) ?? null, vigente: r.vigente === true, siigo: r.siigo === true,
    deConciliacion: r.de_conciliacion === true, enRevision: r.en_revision === true,
    padreEstado: (r.padre_estado as string | null) ?? null, padreDescartado: r.padre_estado === 'descartado',
    liquidadoEn: r.liquidado_en ? new Date(r.liquidado_en as string) : null,
    envioSalio: r.envio_salio === true, envioReprogramable: r.envio_reprogramable === true,
  }));
}

/** Vigentes de los registros dados, para calcular «el mismo papel». */
async function vigentesDeRegistros(lector: Lector, filas: readonly FilaSoporteCambio[]) {
  const soat = [...new Set(filas.map((f) => f.soatId).filter((x): x is string => !!x))];
  const imp = [...new Set(filas.map((f) => f.impuestoId).filter((x): x is string => !!x))];
  const der = [...new Set(filas.map((f) => f.derechoId).filter((x): x is string => !!x))];
  if (soat.length + imp.length + der.length === 0) return [];
  return (await lector.execute(sql`SELECT sp.id, sp.tipo, sp.nombre_archivo, sp.subido_en, sp.soat_id, sp.impuesto_id, sp.derecho_id
    FROM flito_soportes sp
   WHERE ${soporteVigenteEn('sp')}
     AND (sp.soat_id = ANY(${arrUuid(soat)}) OR sp.impuesto_id = ANY(${arrUuid(imp)}) OR sp.derecho_id = ANY(${arrUuid(der)}))
   ORDER BY sp.subido_en DESC, sp.id`)) as unknown as {
    id: string; tipo: string; nombre_archivo: string; subido_en: string; soat_id: string | null; impuesto_id: string | null; derecho_id: string | null;
  }[];
}

/** Evalúa los soportes dados (GET o, con la `tx`, el POST tras los bloqueos). Ids que no son de `flito_soportes`: ausentes. */
export async function evaluarSoportes(
  lector: Lector, ids: readonly string[], tiposAdmitidos?: ReadonlySet<string>,
): Promise<Map<string, EvaluacionSoporte>> {
  const filas = await leerFilasCambio(lector, ids);
  const vigentes = await vigentesDeRegistros(lector, filas);
  const salida = new Map<string, EvaluacionSoporte>();
  for (const f of filas) {
    const registro = registroDe(f);
    const papel = papelDe(f.tipo);
    const otros = papel === null || registro === null ? [] : vigentes
      .filter((v) => v.id !== f.id && papelDe(v.tipo) === papel
        && (v.soat_id ?? v.impuesto_id ?? v.derecho_id) === registro.id)
      .map((v) => ({ id: String(v.id), tipo: v.tipo, nombreArchivo: v.nombre_archivo, subidoEn: new Date(v.subido_en) }));
    const queda = papel === null ? null : elegirQueda(papel, otros);
    const motivoNoCambiable = motivoNoCambiableDe(f, tiposAdmitidos);
    const motivoNoEliminable: MotivoNoEliminable | null =
      motivoNoCambiable === null && papel === 'derecho' && otros.length === 0 ? 'derecho_registrado' : null;
    salida.set(f.id, {
      fila: f, registro, motivoNoCambiable, motivoNoEliminable, otrosMismoPapel: otros,
      efectoEliminar: efectoDeEliminar(f, otros),
      advertenciasEliminar: advertenciasDeEliminar(f, otros),
      quedaVigente: queda ? { id: queda.id, tipo: queda.tipo, archivo: queda.nombreArchivo } : null,
      avisoReemplazo: papel === 'pago' && f.padreEstado === EstadoImpuesto.PAGADO && f.envioSalio && f.envioReprogramable
        ? 'se_reenvia_a_flit' : null,
    });
  }
  return salida;
}

const SOLO_CONSULTA = (motivo: MotivoNoCambiable): CambioSoporteVista => ({
  cambiable: false, motivoNoCambiable: motivo, eliminable: false, motivoNoEliminable: null, efectoEliminar: null,
  advertenciasEliminar: [], quedaVigente: null, avisoReemplazo: null, devolucionBolsa: null, anteriores: 0,
});

/**
 * Añade el bloque `cambio` a cada soporte de la lista (solo las 3 entradas de Gestión, solo sin enlace). Una lectura por
 * lote: filas, vigentes del mismo registro, anteriores y, por registro con efecto `vuelve_a_solicitado`, la bolsa.
 */
export async function conCambio<T extends { id: string; origen: string; tipo: string }>(
  soportes: readonly T[],
  opciones: { lector?: Lector; devolucionBolsa?: LectorDevolucionBolsa; tiposAdmitidos?: ReadonlySet<string> } = {},
): Promise<(T & { cambio: CambioSoporteVista })[]> {
  const lector = opciones.lector ?? db;
  const candidatos = soportes.filter((s) => motivoPorOrigen(s.origen) === null).map((s) => s.id);
  const evals = await evaluarSoportes(lector, candidatos, opciones.tiposAdmitidos);
  const padres = { soatIds: [] as string[], impuestoIds: [] as string[], derechoIds: [] as string[] };
  for (const e of evals.values()) {
    if (e.fila.soatId) padres.soatIds.push(e.fila.soatId);
    if (e.fila.impuestoId) padres.impuestoIds.push(e.fila.impuestoId);
    if (e.fila.derechoId) padres.derechoIds.push(e.fila.derechoId);
  }
  const anteriores = await contarAnteriores(lector, padres);
  const bolsa = new Map<string, { valor: number } | null>();
  for (const e of evals.values()) {
    if (e.efectoEliminar === 'vuelve_a_solicitado' && e.registro && opciones.devolucionBolsa && !bolsa.has(e.registro.id)) {
      bolsa.set(e.registro.id, await opciones.devolucionBolsa(lector, e.registro));
    }
  }
  return soportes.map((s) => {
    const porOrigen = motivoPorOrigen(s.origen);
    const e = evals.get(s.id);
    if (porOrigen !== null || !e) return { ...s, cambio: SOLO_CONSULTA(porOrigen ?? 'tipo_no_admitido') };
    const cambiable = e.motivoNoCambiable === null;
    return {
      ...s,
      cambio: {
        cambiable, motivoNoCambiable: e.motivoNoCambiable,
        eliminable: cambiable && e.motivoNoEliminable === null, motivoNoEliminable: cambiable ? e.motivoNoEliminable : null,
        efectoEliminar: cambiable ? e.efectoEliminar : null,
        advertenciasEliminar: cambiable ? e.advertenciasEliminar : [],
        quedaVigente: cambiable ? e.quedaVigente : null,
        avisoReemplazo: cambiable ? e.avisoReemplazo : null,
        devolucionBolsa: cambiable && e.efectoEliminar === 'vuelve_a_solicitado' && e.registro ? bolsa.get(e.registro.id) ?? null : null,
        anteriores: e.registro ? anteriores.get(claveAnteriores(e.fila.tipo, e.registro.id)) ?? 0 : 0,
      },
    };
  });
}

/** Destinos de reversa que retiran soportes (diseño §«Reversar retira a evidencia»), por registro y estado actual. */
const RETIRO_POR_DESTINO: Readonly<Record<'soat' | 'impuesto', Readonly<Record<string, Readonly<Record<string, readonly PapelSoporte[]>>>>>> = {
  soat: {
    [EstadoSoat.PAGADO]: { [EstadoSoat.SOLICITADO]: ['factura_soat'], [EstadoSoat.CON_NOVEDAD]: ['factura_soat'], [EstadoSoat.PENDIENTE]: ['factura_soat'] },
  },
  impuesto: {
    [EstadoImpuesto.PAGADO]: {
      [EstadoImpuesto.SOLICITADO]: ['pago'], [EstadoImpuesto.CON_NOVEDAD]: ['pago'], [EstadoImpuesto.PENDIENTE]: ['pago', 'liquidacion'],
    },
    [EstadoImpuesto.SOLICITADO]: { [EstadoImpuesto.PENDIENTE]: ['liquidacion'] },
    [EstadoImpuesto.CON_NOVEDAD]: { [EstadoImpuesto.PENDIENTE]: ['liquidacion'] },
  },
};

/** Papeles que retira la reversa de `registro` (en `estado`) hacia `destino`. Vacío = no retira nada. */
export const papelesQueRetira = (tipo: 'soat' | 'impuesto', estado: string, destino: string): readonly PapelSoporte[] =>
  RETIRO_POR_DESTINO[tipo][estado]?.[destino] ?? [];

/**
 * Qué retiraría la reversa a cada destino desde el estado actual (aviso del modal de reversa). La MISMA función que
 * usa el envoltorio de la reversa al ejecutar (B2/B3). Solo soportes `cambiable`: los de solo consulta se quedan.
 */
export async function retiroAlReversar(
  lector: Lector, registro: { tipo: 'soat' | 'impuesto'; id: string; estado: string }, tiposAdmitidos?: ReadonlySet<string>,
): Promise<RetiroAlReversar[]> {
  const destinos = RETIRO_POR_DESTINO[registro.tipo][registro.estado];
  if (!destinos) return [];
  const col = registro.tipo === 'soat' ? sql.raw('sp.soat_id') : sql.raw('sp.impuesto_id');
  const ids = ((await lector.execute(sql`SELECT sp.id FROM flito_soportes sp WHERE ${col} = ${registro.id} AND ${soporteVigenteEn('sp')}`)) as unknown as { id: string }[])
    .map((r) => String(r.id));
  const evals = [...(await evaluarSoportes(lector, ids, tiposAdmitidos)).values()].filter((e) => e.motivoNoCambiable === null);
  return Object.entries(destinos).map(([destino, papeles]) => {
    const soportes = evals.filter((e) => papeles.includes(papelDe(e.fila.tipo)!));
    return {
      destino,
      soportes: soportes.map((e) => ({ id: e.fila.id, tipo: e.fila.tipo, nombreArchivo: e.fila.nombreArchivo })),
      comprobanteEnviadoAFlit: registro.tipo === 'impuesto' && papeles.includes('pago')
        && soportes.some((e) => papelDe(e.fila.tipo) === 'pago' && e.fila.envioSalio),
    };
  });
}
