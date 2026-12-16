// Datos de la maqueta v4 (Épica #14911). 100 % FICTICIOS: empresas, gestores y placas inventados.
// Solo usa lo que el motor de la torre del cliente ya tiene (`@operaciones/shared-types`): las 7 alertas con su
// frase y definición, los estados del flujo (Borrador → Enviado a OT → Asignado → Entregado → Aprobado), los
// rechazados, los cortes `organismo` / `gestor` / `flit_estado` y la serie de aprobados por día/semana/mes.
// Sin fugas anulado/revocado/abortado ni importes (supuesto de la Revisión v4).
import {
  ALERTAS_TORRE_CLIENTE,
  CATALOGO_ORIGENES_TORRE_CLIENTE,
  COLUMNAS_PUBLICAS_TORRE_CLIENTE,
  type AlertaTorreCliente,
  type AgrupacionSerieTorreCliente,
  type CifraTorreCliente,
  type ClaveAlertaTorreCliente,
  type ColumnaTorreCliente,
  type CorteTorreCliente,
  type OrigenTorreCliente,
  type RangoFechasTorreCliente,
  type ResultadoDetalleTorreCliente,
  type SeveridadAlertaTorreCliente,
  type TipoColumnaDetalle,
} from '@operaciones/shared-types';

export const HOY = '2026-12-11';
export const GENERADO_EN = '2026-12-11T15:42:00.000Z'; // 10:42 en Bogotá
/** Periodo por defecto del motor: el mes en curso de Bogotá. */
export const RANGO_INICIAL: RangoFechasTorreCliente = { desde: '2026-12-01', hasta: HOY };
const DIAS_BASE = 11; // las cifras de las semillas son de «Este mes» (1–11 dic)

export type Salud = SeveridadAlertaTorreCliente;

export function cifra(valor: number, origen: OrigenTorreCliente, corte?: CorteTorreCliente): CifraTorreCliente {
  return { valor, detalle: valor === 0 ? null : { origen, ...(corte ? { corte } : {}) } };
}

// ── Las 7 alertas (copy del motor: `ALERTAS_DEF` del API y el catálogo público) ────────────────────────

const UMBRAL: Record<ClaveAlertaTorreCliente, { valor: number; unidad: 'dias' | 'horas' } | null> = {
  borrador_abandonado: { valor: 5, unidad: 'dias' }, sin_respuesta_organismo: { valor: 3, unidad: 'dias' },
  soat_por_vencer: { valor: 30, unidad: 'dias' }, soat_sin_gestion: { valor: 24, unidad: 'horas' },
  impuesto_sin_gestion: { valor: 48, unidad: 'horas' }, aprobado_sin_soporte: null, retenido: null,
};
const FRASE: Record<ClaveAlertaTorreCliente, [string, string]> = {
  borrador_abandonado: ['{n} trámite lleva más de {u} días en borrador.', '{n} trámites llevan más de {u} días en borrador.'],
  sin_respuesta_organismo: ['{n} trámite radicado lleva más de {u} días sin respuesta del organismo de tránsito.', '{n} trámites radicados llevan más de {u} días sin respuesta del organismo de tránsito.'],
  soat_por_vencer: ['{n} SOAT vence en los próximos {u} días.', '{n} SOAT vencen en los próximos {u} días.'],
  soat_sin_gestion: ['{n} SOAT lleva más de {u} horas sin soporte.', '{n} SOAT llevan más de {u} horas sin soporte.'],
  impuesto_sin_gestion: ['{n} impuesto vehicular lleva más de {u} horas sin soporte.', '{n} impuestos vehiculares llevan más de {u} horas sin soporte.'],
  aprobado_sin_soporte: ['{n} trámite aprobado no tiene todos sus soportes de pago.', '{n} trámites aprobados no tienen todos sus soportes de pago.'],
  retenido: ['{n} trámite está retenido.', '{n} trámites están retenidos.'],
};

function alertas(valores: number[], criticos: number[] = []): AlertaTorreCliente[] {
  return ALERTAS_TORRE_CLIENTE.map((clave, i) => {
    const valor = valores[i] ?? 0;
    const u = UMBRAL[clave];
    const origen = `alerta_${clave}` as OrigenTorreCliente;
    const def = CATALOGO_ORIGENES_TORRE_CLIENTE[origen];
    return {
      clave, valor, detalle: valor === 0 ? null : { origen }, umbral: u,
      etiqueta: def.etiqueta,
      frase: valor === 0 ? 'Al día.' : FRASE[clave][valor === 1 ? 0 : 1].replace('{n}', String(valor)).replace('{u}', String(u?.valor ?? '')),
      definicion: def.definicion.split('{umbral}').join(String(u?.valor ?? '')),
      severidad: valor === 0 ? 'ok' : (criticos[i] ?? 0) > 0 ? 'critico' : 'atencion',
    };
  });
}

// ── Modelo de la ficha ─────────────────────────────────────────────────────────────────────────────────

export interface PasoRutina { cuando: string; tarea: string; flitoLoHace: boolean }

/** Estados del flujo que el motor ya conoce (corte `flit_estado` de `creados`). */
export const ETAPAS = [
  ['borrador', 'Borrador'], ['enviado a ot', 'Enviado a OT'], ['asignado', 'Asignado'], ['entregado', 'Entregado'], ['aprobado', 'Aprobado'],
] as const;

export interface ClienteFicha {
  id: string; nombre: string; etiquetas: string[]; modelo: string;
  /** Concesión (ADR-0054): el padre incluye a sus hijas; la hija es de un nivel. */
  hijas?: string[]; padre?: string;
  alertas: AlertaTorreCliente[];
  enCursoHoy: number;
  /** De los creados en «Este mes», cuántos hay hoy en cada estado del flujo (orden de `ETAPAS`). */
  etapas: number[]; rechazados: number;
  medianaDias: number | null; p90Dias: number | null;
  soatPagados: number; impuestosPagados: number;
  organismos: [string, string, number][];
  gestores: [string | null, number][];
  rutina: PasoRutina[];
}

const ORGANISMOS: [string, string][] = [
  ['Medellín', '05001'], ['Envigado', '05266'], ['Sabaneta', '05631'], ['Funza', '25286'], ['Palmira', '76520'],
  ['La Calera', '25377'], ['Bello', '05088'], ['Cali', '76001'], ['Itagüí', '05360'], ['Chía', '25175'],
];
/** Personas FICTICIAS (vista interna: «Quién radica» con nombres, decisión 4 de David). */
const GESTORES = ['Paula Restrepo', 'Julián Ortiz', 'Natalia Gil', 'Camilo Duarte', 'Sara Montoya', 'Andrés Lozano'];

/** Pseudoazar determinista por cliente (la maqueta se ve igual en cada carga). */
function semilla(id: string) {
  let s = ([...id].reduce((t, c) => t * 31 + c.charCodeAt(0), 7) % 2147483646) + 1;
  return () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
}

const RUTINA_COMPLETA: PasoRutina[] = [
  { cuando: '8:00', tarea: 'Revisar los SOAT pagados ayer y sus soportes', flitoLoHace: true },
  { cuando: '8:30', tarea: 'Pedir SOAT e impuestos de los trámites nuevos', flitoLoHace: false },
  { cuando: '11:00', tarea: 'Seguimiento a impuestos sin pagar con el proveedor', flitoLoHace: true },
  { cuando: '16:00', tarea: 'Aviso «para su aprobación mañana» por organismo', flitoLoHace: true },
  { cuando: '17:00', tarea: 'Cruzar asignados contra SOAT y pasarlos a Entregado', flitoLoHace: false },
  { cuando: 'Lunes', tarea: 'Control semanal de impuestos y retenidos', flitoLoHace: true },
];
const RUTINA_CORTA: PasoRutina[] = [
  { cuando: '9:00', tarea: 'Revisar borradores con más de 5 días', flitoLoHace: true },
  { cuando: '15:00', tarea: 'Llamar al organismo por los radicados sin respuesta', flitoLoHace: false },
];

/**
 * Cliente con cifras derivadas de su volumen del mes. `al` = las 7 alertas en el orden del contrato
 * (borrador · sin respuesta · SOAT por vencer · SOAT sin soporte · impuesto sin soporte · aprobado sin soporte ·
 * retenido); `cr` = cuántas de cada una pasan el umbral crítico.
 */
function cliente(id: string, nombre: string, etiquetas: string[], modelo: string, volumen: number, al: number[], cr: number[] = [], extra: Partial<ClienteFicha> = {}): ClienteFicha {
  const r = semilla(id);
  const p = (f: number) => Math.round(volumen * f);
  const nOrg = volumen === 0 ? 0 : 1 + Math.floor(r() * 4);
  const inicio = Math.floor(r() * ORGANISMOS.length);
  const pesosOrg = [0.46, 0.27, 0.16, 0.11].slice(0, nOrg);
  const sumaPesos = pesosOrg.reduce((a, b) => a + b, 0) || 1;
  const organismos = pesosOrg.map((w, i) => {
    const [n, c] = ORGANISMOS[(inicio + i) % ORGANISMOS.length];
    return [n, c, Math.max(1, Math.round((volumen * w) / sumaPesos))] as [string, string, number];
  });
  const nGes = volumen === 0 ? 0 : 2 + Math.floor(r() * 3);
  const gestores: [string | null, number][] = volumen === 0 ? [] : [
    ...Array.from({ length: nGes }, (_, i) => [GESTORES[(inicio + i) % GESTORES.length], Math.max(1, p(0.34 / (i + 1)))] as [string, number]),
    [null, Math.max(1, p(0.12))],
  ];
  gestores.sort((a, b) => b[1] - a[1]);
  return {
    id, nombre, etiquetas, modelo, alertas: alertas(al, cr), enCursoHoy: p(0.08) + p(0.03) + p(0.06) + p(0.13),
    etapas: [p(0.08), p(0.03), p(0.06), p(0.13), p(0.64)], rechazados: p(0.03),
    medianaDias: volumen === 0 ? null : Math.round((1.4 + r() * 3.4) * 10) / 10,
    p90Dias: volumen === 0 ? null : Math.round(4 + r() * 6),
    soatPagados: p(0.7), impuestosPagados: p(0.48),
    organismos, gestores, rutina: [], ...extra,
  };
}

export const CLIENTES: ClienteFicha[] = [
  cliente('301', 'Andina Movilidad', ['Concesión', 'Matrícula inicial', 'SOAT + impuesto', 'Antioquia y Valle'],
    'Concesionario con dos compañías hijas. Por cada matrícula: SOAT siempre, impuesto en Antioquia y recogida diaria por organismo.',
    620, [4, 6, 9, 3, 2, 1, 3], [0, 2, 0, 1, 0, 0, 1], { hijas: ['302', '303'], rutina: RUTINA_COMPLETA }),
  cliente('302', 'Andina Renting', ['Traspasos', 'Autogestión'], 'Hija de la concesión Andina. Se autogestiona el SOAT; FLIT radica los traspasos.',
    210, [1, 2, 3, 0, 0, 0, 1], [0, 1, 0, 0, 0, 0, 0], { padre: '301', rutina: RUTINA_CORTA }),
  cliente('303', 'Andina Leasing', ['Matrícula inicial'], 'Hija de la concesión Andina. Matrículas de vehículos en leasing.',
    95, [0, 1, 2, 0, 1, 0, 0], [], { padre: '301' }),
  cliente('304', 'Camiones del Caribe', ['Carga pesada', 'Traspasos'], 'Traspasos de tractocamiones; impuesto con el departamento del Atlántico.',
    140, [6, 5, 2, 2, 3, 2, 1], [1, 2, 0, 1, 0, 0, 0]),
  cliente('305', 'Rentacar Pacífico', ['Renting', 'SOAT + impuesto', 'Cali y Palmira'], 'Flota de alquiler con renovación anual de SOAT e impuestos.',
    310, [2, 4, 14, 1, 1, 0, 2], [0, 2, 1, 0, 0, 0, 0], { rutina: RUTINA_CORTA }),
  cliente('306', 'Motos del Valle', ['Motos', 'SOAT + impuesto > 125 cc'], 'Motos nuevas: SOAT siempre; impuesto solo si pasa de 125 cc.',
    180, [3, 2, 0, 4, 2, 1, 0], [1, 1, 0, 0, 0, 0, 0]),
  cliente('307', 'Vitrina Norte', ['Matrícula inicial', 'Usados'], 'Vitrinas de nuevos y usados en el norte del Valle de Aburrá.',
    120, [5, 3, 1, 1, 0, 2, 0], [0, 1, 0, 0, 0, 1, 0]),
  cliente('308', 'Autoland', ['8 vitrinas', 'Matrícula inicial'], 'Cliente con 8 vitrinas de varias marcas. Impuesto con el banco del cliente.',
    48, [1, 0, 0, 2, 1, 0, 0], [1, 0, 0, 1, 0, 0, 0]),
  cliente('309', 'Flota Sabana', ['Flota', 'Comparendos'], 'Monitoreo de flota en la Sabana: SOAT e impuestos anuales.',
    75, [0, 1, 6, 2, 1, 0, 0], [0, 0, 1, 0, 0, 0, 0]),
  cliente('310', 'Leasing Cordillera', ['Leasing', 'Traspasos'], 'Traspasos por terminación de leasing.',
    160, [2, 3, 0, 0, 1, 0, 2], [0, 0, 0, 0, 0, 0, 1]),
  cliente('311', 'Eléctricos Aburrá', ['Eléctricos', 'Matrícula inicial'], 'Vehículos eléctricos: sin impuesto los primeros años, SOAT siempre.',
    260, [3, 1, 2, 1, 0, 1, 0]),
  cliente('312', 'Transportes Llanura', ['Carga', 'Villavicencio'], 'Traspasos y levantamientos de prenda de vehículos de carga.',
    66, [1, 2, 0, 0, 2, 0, 1]),
  cliente('313', 'Distribuidora Magdalena', ['Motos', 'Traspasos'], 'Distribuidor de motos con traspasos en la costa.',
    54, [2, 0, 1, 1, 0, 0, 0]),
  cliente('314', 'Motoexpress Cali', ['Motos', 'Cali'], 'Matrículas de motos en Cali; el cliente monta los trámites.',
    88, [0, 2, 0, 1, 0, 0, 0]),
  cliente('315', 'Autos Santa Fe', ['Matrícula inicial', 'Bogotá'], 'Concesionario de Bogotá con matrículas en Chía y Funza.',
    132, [1, 0, 3, 0, 0, 0, 0]),
  cliente('316', 'Grupo Cafetero Motor', ['Traspasos', 'Eje Cafetero'], 'Traspasos en el Eje Cafetero, sobre todo de usados.',
    41, [0, 1, 0, 0, 0, 1, 0]),
  cliente('317', 'Vehículos La Ceja', ['Usados'], 'Vitrina de usados del oriente antioqueño.',
    29, [1, 0, 0, 0, 0, 0, 0]),
  cliente('318', 'Mundo Moto Bello', ['Motos', 'Bello'], 'Motos en Bello: SOAT con el aliado, impuesto por cuenta del cliente.',
    57, [0, 0, 2, 0, 0, 0, 0]),
  cliente('319', 'Taxis Unidos Funza', ['Servicio público', 'Funza'], 'Traspasos de taxis y cambio de servicio.',
    23, [0, 0, 0, 0, 0, 0, 1]),
  cliente('320', 'Renting Ecovía', ['Renting', 'Autogestión'], 'Se autogestiona SOAT, impuestos y Entregado: Operaciones solo monitorea.',
    340, [0, 0, 0, 0, 0, 0, 0], [], { rutina: [{ cuando: 'Diario', tarea: 'Monitorear tiempos y rechazos', flitoLoHace: true }] }),
  cliente('321', 'Aliado Trámites Express', ['Aliado', 'Varios organismos'], 'Aliado con traspasos y matrículas en varios organismos.',
    37, [0, 0, 0, 0, 0, 0, 0]),
  cliente('322', 'Comercial Orinoquía', ['Nuevo'], 'Cliente nuevo: todavía no crea trámites en FLITO.',
    0, [0, 0, 0, 0, 0, 0, 0]),
];

export const clientePorId = (id: string) => CLIENTES.find((c) => c.id === id) ?? null;

// ── Salud y orden (decisiones 7 y 8) ────────────────────────────────────────────────────────────────────

/** Salud = la peor severidad de sus 7 alertas. */
export function saludDe(c: ClienteFicha): Salud {
  if (c.alertas.some((a) => a.severidad === 'critico')) return 'critico';
  return c.alertas.some((a) => a.severidad === 'atencion') ? 'atencion' : 'ok';
}
export function conteoAlertas(c: ClienteFicha) {
  const criticas = c.alertas.filter((a) => a.severidad === 'critico').length;
  const atencion = c.alertas.filter((a) => a.severidad === 'atencion').length;
  return { criticas, atencion, afectados: c.alertas.reduce((t, a) => t + a.valor, 0) };
}
/** «2 críticas, 1 atención» · «Al día». */
export function resumenAlertas(c: ClienteFicha): string {
  const { criticas, atencion } = conteoAlertas(c);
  const partes = [
    criticas ? `${criticas} ${criticas === 1 ? 'crítica' : 'críticas'}` : '',
    atencion ? `${atencion} atención` : '',
  ].filter(Boolean);
  return partes.length ? partes.join(', ') : 'Al día';
}
/** Orden: críticas ↓, alertas abiertas ↓, trámites afectados ↓, nombre. */
export function ordenarPorAlertas(lista: ClienteFicha[]): ClienteFicha[] {
  return [...lista].sort((a, b) => {
    const x = conteoAlertas(a), y = conteoAlertas(b);
    return y.criticas - x.criticas || (y.criticas + y.atencion) - (x.criticas + x.atencion) || y.afectados - x.afectados || a.nombre.localeCompare(b.nombre, 'es');
  });
}

// ── Cifras del periodo (la maqueta escala las del mes al rango elegido) ───────────────────────────────

const DIA_MS = 86_400_000;
const aFecha = (s: string) => new Date(`${s}T00:00:00Z`);
export const diasDe = (r: RangoFechasTorreCliente) => Math.round((aFecha(r.hasta).getTime() - aFecha(r.desde).getTime()) / DIA_MS) + 1;
/** Regla del motor: ≤ 31 días → día, ≤ 183 → semana, más → mes. */
export const agrupacionDe = (r: RangoFechasTorreCliente): AgrupacionSerieTorreCliente => {
  const d = diasDe(r);
  return d <= 31 ? 'dia' : d <= 183 ? 'semana' : 'mes';
};

export interface Periodo {
  etapas: CifraTorreCliente[]; creados: CifraTorreCliente; rechazados: CifraTorreCliente; aprobados: CifraTorreCliente;
  medianaDias: number | null; p90Dias: number | null; soat: CifraTorreCliente; impuestos: CifraTorreCliente;
  organismos: { nombre: string; n: CifraTorreCliente }[];
  gestores: { nombre: string; n: CifraTorreCliente; sinGestor: boolean }[];
  serie: { etiqueta: string; valor: number }[]; agrupacion: AgrupacionSerieTorreCliente;
}

const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const etiquetaDia = (d: Date) => `${d.getUTCDate()} ${MES_CORTO[d.getUTCMonth()]}`;

/** `factor` < 1 = alcance «Solo el padre» de una concesión. */
export function periodoDe(c: ClienteFicha, r: RangoFechasTorreCliente, factor = 1): Periodo {
  const k = (diasDe(r) / DIAS_BASE) * factor;
  const e = (n: number) => Math.round(n * k);
  const etapas = c.etapas.map((n, i) => cifra(e(n), 'creados', { dimension: 'flit_estado', valor: ETAPAS[i][0] }));
  const aprob = e(c.etapas[4]);
  // Creados incluye los que se cerraron sin aprobarse (anulados, abortados…): no se pintan como etapa (supuesto v4).
  const creados = etapas.reduce((t, x) => t + x.valor, 0) + e(c.rechazados) + Math.round(e(c.etapas[0]) * 0.4);
  const agrupacion = agrupacionDe(r);
  const r1 = semilla(c.id + r.desde + r.hasta);
  const puntos: { etiqueta: string; peso: number }[] = [];
  const d0 = aFecha(r.desde), d1 = aFecha(r.hasta);
  if (agrupacion === 'dia') {
    for (let d = new Date(d0); d <= d1; d = new Date(d.getTime() + DIA_MS)) {
      const finde = d.getUTCDay() === 0 || d.getUTCDay() === 6;
      puntos.push({ etiqueta: etiquetaDia(d), peso: finde ? 0.15 + r1() * 0.2 : 0.6 + r1() });
    }
  } else if (agrupacion === 'semana') {
    for (let d = new Date(d0); d <= d1; d = new Date(d.getTime() + 7 * DIA_MS)) puntos.push({ etiqueta: etiquetaDia(d), peso: 0.7 + r1() * 0.6 });
  } else {
    for (let d = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), 1)); d <= d1; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
      puntos.push({ etiqueta: `${MES_CORTO[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`, peso: 0.7 + r1() * 0.6 });
    }
  }
  const totalPeso = puntos.reduce((t, x) => t + x.peso, 0) || 1;
  return {
    etapas, creados: cifra(creados, 'creados'), rechazados: cifra(e(c.rechazados), 'rechazados_de_creados'), aprobados: cifra(aprob, 'aprobados'),
    medianaDias: aprob ? c.medianaDias : null, p90Dias: aprob ? c.p90Dias : null,
    soat: cifra(e(c.soatPagados), 'soat_pagados'),
    impuestos: cifra(e(c.impuestosPagados), 'impuestos_por_estado', { dimension: 'estado', valor: 'pagado' }),
    organismos: c.organismos.map(([nombre, clave, n]) => ({ nombre, n: cifra(e(n), 'creados', { dimension: 'organismo', valor: clave }) })).filter((o) => o.n.valor > 0),
    gestores: c.gestores.map(([g, n]) => ({ nombre: g ?? 'Sin gestor', sinGestor: g === null, n: cifra(e(n), 'creados', { dimension: 'gestor', valor: g }) })).filter((g) => g.n.valor > 0),
    serie: aprob ? puntos.map((x) => ({ etiqueta: x.etiqueta, valor: Math.round((aprob * x.peso) / totalPeso) })) : [],
    agrupacion,
  };
}

/** Alertas con el alcance «Solo el padre» (la maqueta escala; el producto lo pide al API con ese alcance). */
export function alertasCon(c: ClienteFicha, factor: number): AlertaTorreCliente[] {
  if (factor === 1) return c.alertas;
  return alertas(c.alertas.map((a) => Math.floor(a.valor * factor)), c.alertas.map((a) => (a.severidad === 'critico' ? 1 : 0)));
}

// ── Detalle de una cifra (lo pide el PanelDetalle real; la maqueta intercepta el fetch) ────────────────

const ETIQUETA_COL: Record<ColumnaTorreCliente, [string, TipoColumnaDetalle]> = {
  placa: ['Placa', 'texto'], tipo_tramite: ['Trámite', 'texto'], organismo: ['Organismo', 'texto'], compania: ['Compañía', 'texto'],
  estado: ['Estado', 'texto'], dias_en_estado: ['Días en el estado', 'dias'], creado_en: ['Creado', 'fecha'], aprobado_en: ['Aprobado', 'fecha'],
  gestor: ['Gestor', 'texto'], vence_el: ['Vence', 'fecha'], estado_vigencia: ['Vigencia', 'texto'], motivo: ['Motivo', 'texto'],
  fecha_pago: ['Pagado', 'fecha'], con_soporte: ['Con soporte', 'booleano'],
};
const PLACAS = ['ABC123', 'ABC124', 'ABC125', 'DEF201', 'DEF202', 'DEF203', 'GHI301', 'GHI302', 'GHI303', 'JKL401', 'JKL402', 'JKL403'];
const TRAMITES = ['Matrícula inicial', 'Traspaso', 'Levantamiento de prenda', 'Duplicado de placas', 'Cambio de color'];

/** Lo último que se pulsó: el panel contrasta su `total` con `valor`. */
export const ultimaCifra: { valor: number; compania: string; organismos: string[] } = { valor: 0, compania: '', organismos: [] };

export function detalleFicticio(body: { origen: OrigenTorreCliente; corte?: CorteTorreCliente; pagina: number; tamano: 25 | 50 | 100 }): ResultadoDetalleTorreCliente {
  const def = CATALOGO_ORIGENES_TORRE_CLIENTE[body.origen];
  // Vista interna (decisión 4): el detalle SÍ proyecta la columna «Gestor».
  const ids = COLUMNAS_PUBLICAS_TORRE_CLIENTE[def.entidad];
  const total = ultimaCifra.valor;
  const desde = (body.pagina - 1) * body.tamano;
  const n = Math.max(0, Math.min(body.tamano, total - desde));
  const corte = body.corte;
  const etapa = corte?.dimension === 'flit_estado' ? ETAPAS.find((x) => x[0] === corte.valor)?.[1] : undefined;
  const orgs = ultimaCifra.organismos.length ? ultimaCifra.organismos : ['Medellín'];
  const filas = Array.from({ length: n }, (_, j) => {
    const i = desde + j;
    const dia = `2026-12-${String(1 + (i % 11)).padStart(2, '0')}`;
    const v: Record<string, string | number | boolean | null> = {
      placa: PLACAS[i % PLACAS.length], tipo_tramite: TRAMITES[i % TRAMITES.length],
      organismo: corte?.dimension === 'organismo' ? ORGANISMOS.find((o) => o[1] === corte.valor)?.[0] ?? null : orgs[i % orgs.length],
      compania: ultimaCifra.compania, estado: etapa ?? ['Entregado', 'Asignado', 'Aprobado'][i % 3],
      dias_en_estado: 2 + (i % 9), creado_en: dia, aprobado_en: etapa === 'Aprobado' ? dia : null,
      gestor: corte?.dimension === 'gestor' ? corte.valor : i % 5 === 4 ? null : GESTORES[i % GESTORES.length],
      vence_el: `2027-01-${String(1 + (i % 28)).padStart(2, '0')}`, estado_vigencia: 'Por vencer', motivo: 'Sin soporte de pago',
      fecha_pago: dia, con_soporte: i % 2 === 0,
    };
    return Object.fromEntries(ids.map((c) => [c, v[c] ?? null]));
  });
  return {
    origen: body.origen, corte: corte ?? null, hoy: def.modo === 'foto', etiqueta: def.etiqueta,
    definicion: def.definicion.split('{umbral}').join(String(UMBRAL[body.origen.replace('alerta_', '') as ClaveAlertaTorreCliente]?.valor ?? '')), total,
    columnas: ids.map((id) => ({ id, etiqueta: ETIQUETA_COL[id][0], tipo: ETIQUETA_COL[id][1] })),
    filas, pagina: body.pagina, tamano: body.tamano, truncado: false, rango: def.modo === 'foto' ? null : RANGO_INICIAL, generadoEn: GENERADO_EN,
  };
}
