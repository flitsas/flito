// FLITO torre de control por cliente — el CÁLCULO de cada bloque de la vista pública (Épica #14682, ADR-0058).
// Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §5.2–§5.3 (con las decisiones del contract-first de B2).
//
//   RN-TC-B1  Ninguna cifra tiene SQL propio: todas salen de un `FragmentoDetalle` del motor de la Torre
//             (`contarConjuntos`, `contarPorDimension`, `percentilesPorDimension`), el MISMO que lista `/detalle`
//             (ADR-0047). Cada cifra > 0 lleva el pedido de detalle que la abre; con 0, `detalle: null`.
//   RN-TC-B2  El alcance es SIEMPRE `publico_companias` (lo pone el servidor a partir del enlace) y `dinero:false`: no hay
//             ningún campo de dinero, ni correo, ni cédula. El gestor va con su nombre (RN-7).
//   RN-TC-B3  Porcentajes, medianas y p90 no tienen detalle propio: abren su base (tasa → numerador/denominador; tiempo →
//             aprobados del periodo). La mediana y el p90 son `percentile_cont` sobre el fragmento de `aprobados`.
//   RN-TC-B4  Series y tendencia: ≤ 31 días → por día, ≤ 183 → por semana (lunes), más → por mes. Un tramo es `parcial` si
//             contiene hoy. La clave de cada tramo es la misma que la del corte (`claveAgrupacion`).
//   RN-TC-B5  Tablas: filas ordenadas por creados (desc) y las que no caben en el top se suman en «Los demás», sin
//             detalle propio. La fila «Total» es la suma de las filas (cada registro cae en un solo valor del corte) y abre
//             el origen sin corte.
//   D3 (David): «retenido» = trámite en curso detenido hasta que se resuelva su novedad (conjunto `retenidos`).
import {
  CATALOGO_ORIGENES_TORRE_CLIENTE, TRAMOS_ANTIGUEDAD_TORRE,
  type AgrupacionSerieTorreCliente, type AlertaTorreCliente, type AntiguedadTorreCliente, type AvanceTorreCliente,
  type ClaveAlertaTorreCliente,
  type CifraTorreCliente, type CorteTorreCliente, type DerechosTorreCliente, type DimensionCorteTorreCliente,
  type FilaOrganismoTorreCliente, type FilaTablaTorreCliente, type ImpuestosTorreCliente, type IndicadoresTorreCliente,
  type OrigenTorreCliente, type PuntoSerieTorreCliente, type SoatTorreCliente, type TablaTorreCliente,
  type TendenciaTorreCliente,
} from '@operaciones/shared-types';
import {
  DIAS_CREACION_A_APROBACION, contarConjuntos, contarPorDimension, percentilesPorDimension, type Umbrales,
} from '../flito-torre/flito-torre.conjuntos.js';
import { diasDeRango, sumarDias, type RangoResuelto } from '../flito-torre/flito-torre.filtro.js';
import { nombreOrganismo, type Ejecutor } from '../flito-torre/flito-torre.metricas.service.js';
import { pctONull, r1, type ContextoTablero } from '../flito-torre/flito-torre.tablero-comun.js';
import {
  ALERTAS_DEF, OPCIONES_TABLERO, ORDEN_ALERTAS, ORIGENES_INTERNOS, definicionDe, fraseAlerta, pedidoDe, segmentosDe, umbralDe,
} from './flito-torre-cliente.origenes.js';

/** Lo que el tablero sabe del cliente: el alcance que resolvió el servidor a partir del enlace. */
export interface AlcancePublico {
  clienteId: number;
  esCabeza: boolean;
  /** El cliente y, si es cabeza, sus hijas (ids y nombres de `clients`). */
  companias: readonly { id: number; nombre: string }[];
}

/** Todo lo que un bloque necesita: contextos del periodo, del periodo anterior y de hoy, umbrales y agrupación. */
export interface EntornoTablero {
  alc: AlcancePublico;
  ctx: ContextoTablero;
  ctxAnterior: ContextoTablero;
  ctxHoy: ContextoTablero;
  u: Umbrales;
  rango: RangoResuelto;
  hoy: string;
  agrupacion: AgrupacionSerieTorreCliente;
}

/** Filas visibles de cada tabla antes de «Los demás» (RN-TC-B5). */
export const TOP_FILAS_TORRE_CLIENTE = 10;

// ── Conteos sobre los fragmentos del motor ──────────────────────────────────────────────────────────────

interface Pedido { clave: string; origen: OrigenTorreCliente; corte?: CorteTorreCliente }

const modoDe = (o: OrigenTorreCliente) => CATALOGO_ORIGENES_TORRE_CLIENTE[o].modo;

/** RN-TC-B1: `contarConjuntos` por modo (las fotos sin rango); una consulta por grupo de base. */
async function contar(q: Ejecutor, ctx: ContextoTablero, u: Umbrales, pedidos: readonly Pedido[]): Promise<Record<string, number>> {
  const salida: Record<string, number> = {};
  for (const modo of ['foto', 'rango'] as const) {
    const ps = pedidos.filter((p) => modoDe(p.origen) === modo);
    if (!ps.length) continue;
    Object.assign(salida, await contarConjuntos(q, ctx, u, ps.map((p) => ({
      clave: p.clave, conjunto: ORIGENES_INTERNOS[p.origen].conjunto, segmentos: segmentosDe(p.corte),
    })), OPCIONES_TABLERO[modo]));
  }
  return salida;
}

/** Una sola cifra. */
const contarUno = async (q: Ejecutor, ctx: ContextoTablero, u: Umbrales, origen: OrigenTorreCliente): Promise<number> =>
  (await contar(q, ctx, u, [{ clave: 'n', origen }])).n ?? 0;

/** RN-TC-B1: cuántos hay por cada valor del corte (la MISMA expresión que filtra el detalle). */
const porDimension = (q: Ejecutor, ctx: ContextoTablero, u: Umbrales, origen: OrigenTorreCliente, d: DimensionCorteTorreCliente) =>
  contarPorDimension(q, ctx, u, ORIGENES_INTERNOS[origen].conjunto, d, OPCIONES_TABLERO[modoDe(origen)]);

/** RN-TC-B3: mediana y p90 de los días de creación a aprobación sobre el fragmento de `aprobados`. */
const percentilesAprobacion = (q: Ejecutor, ctx: ContextoTablero, u: Umbrales, d: DimensionCorteTorreCliente | null) =>
  percentilesPorDimension(q, ctx, u, ORIGENES_INTERNOS.aprobados.conjunto, DIAS_CREACION_A_APROBACION, d, OPCIONES_TABLERO.rango);

const cifra = (valor: number, origen: OrigenTorreCliente, corte?: CorteTorreCliente, hoy?: boolean): CifraTorreCliente =>
  ({ valor, detalle: pedidoDe(valor, origen, corte, hoy) });
const deMapa = (m: Map<string | null, number>, k: string | null): number => m.get(k) ?? 0;
const sumaDe = (m: Map<string | null, number>): number => [...m.values()].reduce((a, b) => a + b, 0);
const r1ONull = (v: number | null | undefined): number | null => (v == null ? null : r1(v));
const variacion = (actual: number, anterior: number): number | null => (anterior > 0 ? r1(((actual - anterior) / anterior) * 100) : null);

// ── Tramos de las series (RN-TC-B4) ─────────────────────────────────────────────────────────────────────

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const diaMes = (d: string): string => `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]}`;
const lunesDe = (d: string): string => sumarDias(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));

export function agrupacionDe(r: RangoResuelto): AgrupacionSerieTorreCliente {
  const d = diasDeRango(r);
  return d <= 31 ? 'dia' : d <= 183 ? 'semana' : 'mes';
}

interface Tramo { clave: string; etiqueta: string; parcial: boolean }

/** Los tramos del rango, con la misma clave que `claveAgrupacion` (día, lunes de la semana o `YYYY-MM`). */
export function tramosDe(r: RangoResuelto, a: AgrupacionSerieTorreCliente, hoy: string): Tramo[] {
  const salida: Tramo[] = [];
  if (a === 'dia') {
    for (let d = r.desde; d <= r.hasta; d = sumarDias(d, 1)) salida.push({ clave: d, etiqueta: diaMes(d), parcial: d === hoy });
  } else if (a === 'semana') {
    for (let l = lunesDe(r.desde); l <= r.hasta; l = sumarDias(l, 7)) {
      salida.push({ clave: l, etiqueta: `Semana del ${diaMes(l)}`, parcial: l <= hoy && hoy <= sumarDias(l, 6) });
    }
  } else {
    let anio = Number(r.desde.slice(0, 4));
    let mes = Number(r.desde.slice(5, 7));
    const fin = r.hasta.slice(0, 7);
    for (;;) {
      const clave = `${anio}-${String(mes).padStart(2, '0')}`;
      if (clave > fin) break;
      salida.push({ clave, etiqueta: `${MESES[mes - 1]} ${anio}`, parcial: hoy.slice(0, 7) === clave });
      mes += 1;
      if (mes > 12) { mes = 1; anio += 1; }
    }
  }
  return salida;
}

const serie = (tramos: readonly Tramo[], valor: (clave: string) => number | null): PuntoSerieTorreCliente[] =>
  tramos.map((t) => ({ clave: t.clave, etiqueta: t.etiqueta, valor: valor(t.clave), parcial: t.parcial }));

// ── Etiquetas de los cortes ─────────────────────────────────────────────────────────────────────────────

const ETIQUETA_ESTADO_PRODUCTO: Record<string, string> = {
  pendiente: 'Pendiente', solicitado: 'Solicitado', con_novedad: 'Con novedad', pagado: 'Pagado',
};
const capitalizar = (s: string): string => (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, ' ');

function etiquetaDe(d: 'organismo' | 'gestor' | 'flit_estado' | 'tipo_tramite' | 'compania', clave: string | null, alc: AlcancePublico): string {
  if (clave == null) {
    return { organismo: 'Sin organismo', gestor: 'Sin gestor', flit_estado: 'Sin estado', tipo_tramite: 'Sin tipo', compania: 'Sin compañía' }[d];
  }
  if (d === 'organismo') return nombreOrganismo(clave);
  if (d === 'compania') return alc.companias.find((c) => String(c.id) === clave)?.nombre ?? `Compañía ${clave}`;
  return clave;
}

// ── Tablas «Rango + Hoy» (RN-TC-B5) ─────────────────────────────────────────────────────────────────────

type DimTabla = 'organismo' | 'gestor' | 'flit_estado' | 'tipo_tramite' | 'compania';

interface Cuentas { creados: number; hoy: number; aprobados: number; rechazados: number }

function filaDe(clave: string | null, etiqueta: string, c: Cuentas, corte: CorteTorreCliente | undefined, conDetalle: boolean): FilaTablaTorreCliente {
  const cif = (v: number, origen: OrigenTorreCliente, hoy?: boolean) => ({ valor: v, detalle: conDetalle ? pedidoDe(v, origen, corte, hoy) : null });
  return { clave, etiqueta, creados: cif(c.creados, 'creados'), hoy: cif(c.hoy, 'creados', true), aprobados: cif(c.aprobados, 'aprobados') };
}

async function tabla(q: Ejecutor, e: EntornoTablero, d: DimTabla): Promise<TablaTorreCliente<FilaOrganismoTorreCliente>> {
  const creados = await porDimension(q, e.ctx, e.u, 'creados', d);
  const hoy = await porDimension(q, e.ctxHoy, e.u, 'creados', d);
  const aprobados = await porDimension(q, e.ctx, e.u, 'aprobados', d);
  const conOrganismo = d === 'organismo';
  const rechazados = conOrganismo ? await porDimension(q, e.ctx, e.u, 'rechazados_de_creados', d) : new Map<string | null, number>();
  const medianas = conOrganismo ? await percentilesAprobacion(q, e.ctx, e.u, d) : new Map();
  const medianaTotal = conOrganismo ? (await percentilesAprobacion(q, e.ctx, e.u, null)).get(null)?.p50 : null;

  const claves = [...new Set([...creados.keys(), ...hoy.keys(), ...aprobados.keys(), ...rechazados.keys()])];
  const cuentas = (k: string | null): Cuentas => ({
    creados: deMapa(creados, k), hoy: deMapa(hoy, k), aprobados: deMapa(aprobados, k), rechazados: deMapa(rechazados, k),
  });
  const conEtiqueta = claves.map((k) => ({ k, etiqueta: etiquetaDe(d, k, e.alc), c: cuentas(k) }))
    .sort((a, b) => b.c.creados - a.c.creados || b.c.aprobados - a.c.aprobados || b.c.hoy - a.c.hoy
      || a.etiqueta.localeCompare(b.etiqueta, 'es'));

  const organismo = (base: FilaTablaTorreCliente, c: Cuentas, corte: CorteTorreCliente | undefined, conDetalle: boolean, mediana: number | null | undefined) => ({
    ...base,
    pctRechazo: pctONull(c.rechazados, c.creados),
    rechazados: { valor: c.rechazados, detalle: conDetalle ? pedidoDe(c.rechazados, 'rechazados_de_creados', corte) : null },
    medianaDiasRespuesta: r1ONull(mediana),
  });
  const armar = (k: string | null, etiqueta: string, c: Cuentas, conDetalle: boolean, total = false): FilaOrganismoTorreCliente => {
    const corte = total ? undefined : { dimension: d, valor: k };
    const base = filaDe(total ? null : k, etiqueta, c, corte, conDetalle);
    if (!conOrganismo) return base as FilaOrganismoTorreCliente;
    return organismo(base, c, corte, conDetalle, total ? medianaTotal : conDetalle ? medianas.get(k)?.p50 : null);
  };

  const visibles = conEtiqueta.slice(0, TOP_FILAS_TORRE_CLIENTE);
  const resto = conEtiqueta.slice(TOP_FILAS_TORRE_CLIENTE);
  const sumar = (xs: typeof conEtiqueta): Cuentas => xs.reduce((a, x) => ({
    creados: a.creados + x.c.creados, hoy: a.hoy + x.c.hoy, aprobados: a.aprobados + x.c.aprobados, rechazados: a.rechazados + x.c.rechazados,
  }), { creados: 0, hoy: 0, aprobados: 0, rechazados: 0 });
  return {
    filas: visibles.map((x) => armar(x.k, x.etiqueta, x.c, true)),
    otros: resto.length ? armar(null, `Los demás (${resto.length})`, sumar(resto), false) : null,
    total: armar(null, 'Total', sumar(conEtiqueta), true, true),
  };
}

// ── Bloques ─────────────────────────────────────────────────────────────────────────────────────────────

/** Alertas que tienen «crítico» (pasan del doble del umbral o, en SOAT por vencer, vencen en 7 días o menos). */
export const CON_CRITICO: ReadonlySet<ClaveAlertaTorreCliente> = new Set<ClaveAlertaTorreCliente>([
  'borrador_abandonado', 'sin_respuesta_organismo', 'soat_por_vencer', 'soat_sin_gestion', 'impuesto_sin_gestion',
]);

/** Severidad de una alerta (§2.4 de la Épica #14911): 0 → `ok`; con algún crítico → `critico`; si no, `atencion`. */
export const severidadAlerta = (valor: number, criticos: number): AlertaTorreCliente['severidad'] =>
  (valor === 0 ? 'ok' : criticos > 0 ? 'critico' : 'atencion');

/**
 * Salud de un cliente = la peor severidad de sus alertas (Épica #14911 §2.4): alguna `critico` → `rojo`; si no, alguna
 * `atencion` → `naranja`; si no → `verde`. La usan la ficha y la lista de Cliente 360 para que nunca diverjan.
 * (`sin_datos` y `desconocida` los decide quien llama: no dependen de las alertas.)
 */
export function saludDe(alertas: readonly Pick<AlertaTorreCliente, 'severidad'>[]): 'verde' | 'naranja' | 'rojo' {
  if (alertas.some((a) => a.severidad === 'critico')) return 'rojo';
  if (alertas.some((a) => a.severidad === 'atencion')) return 'naranja';
  return 'verde';
}

/**
 * El cálculo de cada bloque. Es un objeto (no funciones sueltas) para que los tests puedan sustituir uno con
 * `vi.spyOn` y comprobar que su error no tumba a los demás (RN-11).
 */
export const calculosBloque = {
  async alertas(q: Ejecutor, e: EntornoTablero): Promise<AlertaTorreCliente[]> {
    const pedidos: Pedido[] = [];
    for (const clave of ORDEN_ALERTAS) {
      const origen = ALERTAS_DEF[clave].origen;
      pedidos.push({ clave, origen });
      if (CON_CRITICO.has(clave)) pedidos.push({ clave: `${clave}:critico`, origen, corte: { dimension: 'severidad', valor: 'critico' } });
    }
    const n = await contar(q, e.ctx, e.u, pedidos);
    return ORDEN_ALERTAS.map((clave): AlertaTorreCliente => {
      const origen = ALERTAS_DEF[clave].origen;
      const valor = n[clave] ?? 0;
      const criticos = n[`${clave}:critico`] ?? 0;
      const umbral = ORIGENES_INTERNOS[origen].umbral;
      const valorUmbral = umbralDe(origen, e.u);
      return {
        clave, etiqueta: CATALOGO_ORIGENES_TORRE_CLIENTE[origen].etiqueta, frase: fraseAlerta(clave, valor, e.u),
        definicion: definicionDe(origen, e.u),
        umbral: umbral && valorUmbral != null ? { valor: valorUmbral, unidad: umbral.unidad } : null,
        severidad: severidadAlerta(valor, criticos),
        ...cifra(valor, origen),
      };
    });
  },

  async indicadores(q: Ejecutor, e: EntornoTablero): Promise<IndicadoresTorreCliente> {
    const pedidos: Pedido[] = [
      { clave: 'creados', origen: 'creados' }, { clave: 'aprobados', origen: 'aprobados' },
      { clave: 'aprobadosCoh', origen: 'aprobados_de_creados' }, { clave: 'radicadosCoh', origen: 'radicados_de_creados' },
    ];
    const n = await contar(q, e.ctx, e.u, pedidos);
    const ant = await contar(q, e.ctxAnterior, e.u, pedidos);
    const a = e.agrupacion;
    const sCreados = await porDimension(q, e.ctx, e.u, 'creados', a);
    const sAprobados = await porDimension(q, e.ctx, e.u, 'aprobados', a);
    const sAprobCoh = await porDimension(q, e.ctx, e.u, 'aprobados_de_creados', a);
    const tiempo = (await percentilesAprobacion(q, e.ctx, e.u, null)).get(null);
    const tiempoAnt = (await percentilesAprobacion(q, e.ctxAnterior, e.u, null)).get(null);
    const sTiempo = await percentilesAprobacion(q, e.ctx, e.u, a);
    const enCurso = await contarUno(q, e.ctx, e.u, 'en_curso');
    const porEstado = await porDimension(q, e.ctx, e.u, 'en_curso', 'flit_estado');

    const tramos = tramosDe(e.rango, a, e.hoy);
    const v = (k: string) => n[k] ?? 0;
    const va = (k: string) => ant[k] ?? 0;
    const kpi = (k: 'creados' | 'aprobados', m: Map<string | null, number>) => ({
      ...cifra(v(k), k), anterior: va(k), variacionPct: variacion(v(k), va(k)), serie: serie(tramos, (c) => deMapa(m, c)),
    });
    return {
      agrupacion: a,
      creados: kpi('creados', sCreados),
      aprobados: kpi('aprobados', sAprobados),
      tasaAprobacion: {
        pct: pctONull(v('aprobadosCoh'), v('creados')), anteriorPct: pctONull(va('aprobadosCoh'), va('creados')),
        numerador: cifra(v('aprobadosCoh'), 'aprobados_de_creados'), denominador: cifra(v('creados'), 'creados'),
        radicados: cifra(v('radicadosCoh'), 'radicados_de_creados'),
        serie: serie(tramos, (c) => pctONull(deMapa(sAprobCoh, c), deMapa(sCreados, c))),
      },
      tiempoAprobacion: {
        medianaDias: r1ONull(tiempo?.p50), p90Dias: r1ONull(tiempo?.p90), anteriorMedianaDias: r1ONull(tiempoAnt?.p50),
        base: cifra(v('aprobados'), 'aprobados'),
        serie: serie(tramos, (c) => r1ONull(sTiempo.get(c)?.p50)),
      },
      enCurso: {
        total: cifra(enCurso, 'en_curso'),
        porEstado: [...porEstado.entries()].sort((x, y) => y[1] - x[1]).map(([clave, cuenta]) => ({
          clave, etiqueta: etiquetaDe('flit_estado', clave, e.alc), n: cifra(cuenta, 'en_curso', { dimension: 'flit_estado', valor: clave }),
        })),
      },
    };
  },

  async tendencia(q: Ejecutor, e: EntornoTablero): Promise<TendenciaTorreCliente> {
    const a = e.agrupacion;
    const creados = await porDimension(q, e.ctx, e.u, 'creados', a);
    const aprobados = await porDimension(q, e.ctx, e.u, 'aprobados', a);
    return {
      agrupacion: a,
      puntos: tramosDe(e.rango, a, e.hoy).map((t) => {
        const corte = { dimension: a, valor: t.clave };
        return {
          clave: t.clave, etiqueta: t.etiqueta, parcial: t.parcial,
          creados: cifra(deMapa(creados, t.clave), 'creados', corte), aprobados: cifra(deMapa(aprobados, t.clave), 'aprobados', corte),
        };
      }),
    };
  },

  async avance(q: Ejecutor, e: EntornoTablero): Promise<AvanceTorreCliente> {
    const n = await contar(q, e.ctx, e.u, [
      { clave: 'creado', origen: 'creados' }, { clave: 'radicado', origen: 'radicados_de_creados' },
      { clave: 'aprobado', origen: 'aprobados_de_creados' },
    ]);
    const creados = n.creado ?? 0;
    const origenes = { creado: 'creados', radicado: 'radicados_de_creados', aprobado: 'aprobados_de_creados' } as const;
    return {
      pasos: (['creado', 'radicado', 'aprobado'] as const).map((paso) => ({
        paso, n: cifra(n[paso] ?? 0, origenes[paso]), pct: pctONull(n[paso] ?? 0, creados),
      })),
    };
  },

  async antiguedad(q: Ejecutor, e: EntornoTablero): Promise<AntiguedadTorreCliente> {
    const tramos = await porDimension(q, e.ctx, e.u, 'en_curso', 'tramo_antiguedad');
    const total = sumaDe(tramos);
    return {
      total: cifra(total, 'en_curso'),
      tramos: TRAMOS_ANTIGUEDAD_TORRE.map((t) => ({
        tramo: t.clave, etiqueta: t.etiqueta, pct: pctONull(deMapa(tramos, t.clave), total),
        n: cifra(deMapa(tramos, t.clave), 'en_curso', { dimension: 'tramo_antiguedad', valor: t.clave }),
      })),
    };
  },

  porOrganismo: (q: Ejecutor, e: EntornoTablero) => tabla(q, e, 'organismo'),
  porGestor: (q: Ejecutor, e: EntornoTablero): Promise<TablaTorreCliente> => tabla(q, e, 'gestor'),
  porEstado: (q: Ejecutor, e: EntornoTablero): Promise<TablaTorreCliente> => tabla(q, e, 'flit_estado'),
  porTipo: (q: Ejecutor, e: EntornoTablero): Promise<TablaTorreCliente> => tabla(q, e, 'tipo_tramite'),
  porCompania: (q: Ejecutor, e: EntornoTablero): Promise<TablaTorreCliente> => tabla(q, e, 'compania'),

  async soat(q: Ejecutor, e: EntornoTablero): Promise<SoatTorreCliente> {
    const n = await contar(q, e.ctx, e.u, [{ clave: 'pagados', origen: 'soat_pagados' }, { clave: 'porVencer', origen: 'soat_por_vencer' }]);
    const vigencia = await porDimension(q, e.ctx, e.u, 'soat_vigencia', 'vigencia');
    const semanas = await porDimension(q, e.ctx, e.u, 'soat_por_vencer', 'semana');
    const vig = (valor: string) => cifra(deMapa(vigencia, valor), 'soat_vigencia', { dimension: 'vigencia', valor });
    return {
      pagados: cifra(n.pagados ?? 0, 'soat_pagados'),
      vigencia: { vigente: vig('vigente'), sinRegistro: vig('sin_registro'), noVerificado: vig('no_verificado') },
      porVencer: cifra(n.porVencer ?? 0, 'soat_por_vencer'),
      porVencerPorSemana: [...semanas.entries()].filter((x): x is [string, number] => x[0] != null)
        .sort((x, y) => x[0].localeCompare(y[0]))
        .map(([semana, cuenta]) => ({ semana, n: cifra(cuenta, 'soat_por_vencer', { dimension: 'semana', valor: semana }) })),
    };
  },

  async impuestos(q: Ejecutor, e: EntornoTablero): Promise<ImpuestosTorreCliente> {
    const estados = await porDimension(q, e.ctx, e.u, 'impuestos_por_estado', 'estado');
    const n = await contar(q, e.ctx, e.u, [
      { clave: 'diferencia', origen: 'impuestos_con_diferencia' }, { clave: 'direccion', origen: 'impuestos_direccion_pendiente' },
    ]);
    return {
      porEstado: [...estados.entries()].filter((x): x is [string, number] => x[0] != null).sort((x, y) => y[1] - x[1])
        .map(([estado, cuenta]) => ({
          estado, etiqueta: ETIQUETA_ESTADO_PRODUCTO[estado] ?? capitalizar(estado),
          n: cifra(cuenta, 'impuestos_por_estado', { dimension: 'estado', valor: estado }),
        })),
      novedades: {
        diferenciaValor: cifra(n.diferencia ?? 0, 'impuestos_con_diferencia'),
        direccion: cifra(n.direccion ?? 0, 'impuestos_direccion_pendiente'),
      },
    };
  },

  async derechos(q: Ejecutor, e: EntornoTablero): Promise<DerechosTorreCliente> {
    const n = await contar(q, e.ctx, e.u, [
      { clave: 'pagados', origen: 'derechos_pagados' }, { clave: 'con', origen: 'derechos_con_soporte' },
      { clave: 'sin', origen: 'derechos_sin_soporte' },
    ]);
    return {
      pagados: cifra(n.pagados ?? 0, 'derechos_pagados'), conSoporte: cifra(n.con ?? 0, 'derechos_con_soporte'),
      sinSoporte: cifra(n.sin ?? 0, 'derechos_sin_soporte'),
    };
  },
};

export type NombreBloque = keyof typeof calculosBloque;
