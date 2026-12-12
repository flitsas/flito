// Épica #14911 (ADR-0061, PR b) — de los bloques del motor de la torre del cliente a `DatosInforme` (diseño §3.9).
//
// Lista BLANCA bloque → sección: cada sección copia campo a campo solo cifras y etiquetas de agrupación (tipo,
// estado, organismo, tramo, periodo). **Nunca se lee `porGestor`** (ni `porCompania`, ni el detalle de ninguna cifra):
// el informe y su PDF no llevan gestores ni PII (RN-INF-3). Un bloque del motor en error deja su sección en
// `sin_dato` con el motivo; las secciones sin fuente en FLITO (Q-2) salen siempre `sin_dato`.
//
// «Sin operación» (D-b2): el motor dice `sin_datos` (la compañía nunca tuvo trámites, SOAT, impuestos ni derechos), o
// en el periodo hay 0 trámites creados, 0 aprobados y hoy 0 en curso. Con el bloque de indicadores en error no se
// puede afirmar: se genera (sus secciones salen `sin_dato`).
import {
  DEF_INDICADORES_INFORME, INDICADORES_INFORME,
  type AnsEquipoInforme, type BloqueTorreCliente, type BloquesTorreCliente, type CuerpoModeloInforme, type DatosInforme,
  type FilaAgregadaInforme, type FilaOrganismoInforme, type FilaOrganismoTorreCliente, type FilaTablaTorreCliente,
  type IndicadorInforme, type KpiInforme, type NotasMetodologicasInforme, type PorOtInforme, type PortadaInforme,
  type RangoFechasTorreCliente, type SeccionDatosInforme, type SeccionSinDatoInforme, type SeccionesDatosInforme,
  type TablaTorreCliente, type TiposTramiteInforme, type VisionGeneralInforme,
} from '@operaciones/shared-types';

/** Los bloques que el informe puede leer. `porGestor` y `porCompania` quedan fuera del tipo a propósito. */
export type BloquesInforme = Pick<BloquesTorreCliente, 'indicadores' | 'tendencia' | 'avance' | 'antiguedad' | 'porOrganismo' | 'porEstado' | 'porTipo'>;

export interface EntradaDatosInforme {
  bloques: BloquesInforme;
  modelo: Pick<CuerpoModeloInforme, 'secciones' | 'indicadores'>;
  portada: PortadaInforme;
  periodo: RangoFechasTorreCliente;
  armadoEn: string;
}

export const MOTIVO_SIN_FUENTE_CAUSALES = 'FLITO no registra hoy la causal de cada rechazo del organismo.';
export const MOTIVO_SIN_FUENTE_IDENTIDAD = 'Los datos de identidad de FLIT 2.0 no llegan hoy a FLITO.';
export const MOTIVO_BLOQUE_EN_ERROR = 'No se pudo calcular esta sección al generar el informe.';

const sinDato = (motivo: string): SeccionSinDatoInforme => ({ estado: 'sin_dato', motivo });
const ok = <T>(datos: T): SeccionDatosInforme<T> => ({ estado: 'ok', datos });
const datosDe = <T>(b: BloqueTorreCliente<T>): T | null => (b.estado === 'ok' ? b.datos : null);

/** Variación porcentual redondeada a 1 decimal; null si no hay base. */
function variacion(valor: number | null, anterior: number | null): number | null {
  if (valor == null || anterior == null || anterior === 0) return null;
  return Math.round(((valor - anterior) / anterior) * 1000) / 10;
}

function kpi(clave: IndicadorInforme, b: BloquesInforme): KpiInforme {
  const def = DEF_INDICADORES_INFORME[clave];
  const ind = datosDe(b.indicadores);
  const org = datosDe(b.porOrganismo);
  let valor: number | null = null;
  let anterior: number | null = null;
  let variacionPct: number | null = null;
  switch (clave) {
    case 'creados':
    case 'aprobados':
      if (ind) ({ valor, anterior, variacionPct } = ind[clave]);
      break;
    case 'tasa_aprobacion':
      if (ind) { valor = ind.tasaAprobacion.pct; anterior = ind.tasaAprobacion.anteriorPct; variacionPct = variacion(valor, anterior); }
      break;
    case 'tiempo_aprobacion':
      if (ind) {
        valor = ind.tiempoAprobacion.medianaDias; anterior = ind.tiempoAprobacion.anteriorMedianaDias;
        variacionPct = variacion(valor, anterior);
      }
      break;
    case 'en_curso':
      if (ind) valor = ind.enCurso.total.valor;
      break;
    case 'radicados': {
      const av = datosDe(b.avance);
      valor = av?.pasos.find((p) => p.paso === 'radicado')?.n.valor ?? null;
      break;
    }
    case 'pct_rechazo':
      valor = org?.total.pctRechazo ?? null;
      break;
    case 'dias_respuesta':
      valor = org?.total.medianaDiasRespuesta ?? null;
      break;
  }
  return { clave, etiqueta: def.etiqueta, unidad: def.unidad, valor, anterior, variacionPct };
}

/** Las filas de una tabla del motor con `otros` al final, sin el detalle (que abre listas con datos de trámites). */
function filasDe<F extends FilaTablaTorreCliente>(t: TablaTorreCliente<F>): F[] {
  return t.otros ? [...t.filas, t.otros] : [...t.filas];
}

const filaAgregada = (f: FilaTablaTorreCliente): FilaAgregadaInforme => ({
  etiqueta: f.etiqueta, creados: f.creados.valor, aprobados: f.aprobados.valor, enCursoHoy: f.hoy.valor,
});

const filaOrganismo = (f: FilaOrganismoTorreCliente): FilaOrganismoInforme => ({
  ...filaAgregada(f), rechazados: f.rechazados.valor, pctRechazo: f.pctRechazo, medianaDiasRespuesta: f.medianaDiasRespuesta,
});

function visionGeneral(b: BloquesInforme): SeccionDatosInforme<VisionGeneralInforme> {
  const av = datosDe(b.avance);
  const ant = datosDe(b.antiguedad);
  const ten = datosDe(b.tendencia);
  if (!av && !ant && !ten) return sinDato(MOTIVO_BLOQUE_EN_ERROR);
  return ok({
    avance: av?.pasos.map((p) => ({ paso: p.paso, n: p.n.valor, pct: p.pct })) ?? [],
    antiguedad: ant?.tramos.map((t) => ({ etiqueta: t.etiqueta, n: t.n.valor, pct: t.pct })) ?? [],
    tendencia: ten?.puntos.map((p) => ({ etiqueta: p.etiqueta, creados: p.creados.valor, aprobados: p.aprobados.valor })) ?? [],
  });
}

/** ANS del equipo (D-b9): solo tiempos y tasa, agregados y por organismo. Nunca por funcionario. */
function ansEquipo(b: BloquesInforme): SeccionDatosInforme<AnsEquipoInforme> {
  const ind = datosDe(b.indicadores);
  const org = datosDe(b.porOrganismo);
  if (!ind && !org) return sinDato(MOTIVO_BLOQUE_EN_ERROR);
  return ok({
    tasaAprobacionPct: ind?.tasaAprobacion.pct ?? null,
    tiempoAprobacionMedianaDias: ind?.tiempoAprobacion.medianaDias ?? null,
    tiempoAprobacionP90Dias: ind?.tiempoAprobacion.p90Dias ?? null,
    porOrganismo: org ? filasDe(org).map(filaOrganismo) : [],
  });
}

/** Por OT (Q-3): orden de trámite = trámites creados en el periodo, y cómo están hoy. */
function porOt(b: BloquesInforme): SeccionDatosInforme<PorOtInforme> {
  const ind = datosDe(b.indicadores);
  if (!ind) return sinDato(MOTIVO_BLOQUE_EN_ERROR);
  const est = datosDe(b.porEstado);
  return ok({
    creados: ind.creados.valor,
    aprobados: ind.aprobados.valor,
    enCurso: ind.enCurso.total.valor,
    porEstado: est ? filasDe(est).map((f) => ({ etiqueta: f.etiqueta, n: f.creados.valor })) : [],
  });
}

function tiposTramite(b: BloquesInforme): SeccionDatosInforme<TiposTramiteInforme> {
  const t = datosDe(b.porTipo);
  if (!t) return sinDato(MOTIVO_BLOQUE_EN_ERROR);
  return ok({ filas: filasDe(t).map(filaAgregada), total: filaAgregada(t.total) });
}

function notasMetodologicas(periodo: RangoFechasTorreCliente): NotasMetodologicasInforme {
  return {
    notas: [
      { titulo: 'Periodo', texto: `Del ${periodo.desde} al ${periodo.hasta}, en hora de Bogotá. Las variaciones comparan con el periodo anterior de igual duración.` },
      { titulo: 'Fuente', texto: 'Trámites registrados en FLITO para las compañías del cliente (en una concesión, la cabeza y sus compañías vinculadas).' },
      { titulo: 'Tiempos', texto: 'Mediana: la mitad de los trámites tardó menos. p90: 9 de cada 10 trámites tardaron menos. En días calendario, desde la creación hasta la aprobación.' },
      { titulo: 'En curso', texto: 'Los trámites abiertos a la fecha de generación del informe, sin importar cuándo se crearon.' },
    ],
  };
}

/** `DatosInforme` con SOLO las secciones de la instantánea del modelo (`hallazgos` es el texto de la fila). */
export function armarDatosInforme(e: EntradaDatosInforme): DatosInforme {
  const pedidas = new Set(e.modelo.secciones);
  const indicadores = INDICADORES_INFORME.filter((i) => e.modelo.indicadores.includes(i));
  const constructores: { [K in keyof SeccionesDatosInforme]: () => SeccionesDatosInforme[K] } = {
    portada: () => ok(e.portada),
    kpis: () => ok({ indicadores: indicadores.map((i) => kpi(i, e.bloques)) }),
    vision_general: () => visionGeneral(e.bloques),
    ans_equipo: () => ansEquipo(e.bloques),
    por_ot: () => porOt(e.bloques),
    tipos_tramite: () => tiposTramite(e.bloques),
    causales_rechazo: () => sinDato(MOTIVO_SIN_FUENTE_CAUSALES),
    identidad_flit: () => sinDato(MOTIVO_SIN_FUENTE_IDENTIDAD),
    notas_metodologicas: () => ok(notasMetodologicas(e.periodo)),
  };
  const secciones: Partial<SeccionesDatosInforme> = {};
  for (const clave of Object.keys(constructores) as (keyof SeccionesDatosInforme)[]) {
    if (pedidas.has(clave)) (secciones as Record<string, unknown>)[clave] = constructores[clave]();
  }
  return { periodo: e.periodo, armadoEn: e.armadoEn, secciones };
}

/** D-b2: ¿el cliente no tuvo operación en el periodo? (ver cabecera). */
export function sinOperacion(b: Pick<BloquesInforme, 'indicadores'>): boolean {
  const ind = datosDe(b.indicadores);
  if (!ind) return false;
  return ind.creados.valor === 0 && ind.aprobados.valor === 0 && ind.enCurso.total.valor === 0;
}
