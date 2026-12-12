// Datos de la maqueta de Informes (Épica #14911, PR b). 100 % FICTICIOS: clientes, personas y cifras inventados.
// Ningún nombre de cliente real; ningún nombre de gestor dentro del PDF (§3.6 del diseño).
// Los catálogos de secciones e indicadores son una PROPUESTA de UX para `packages/shared-types` (ver
// docs/ux/epica-14911-informes.md §3.4): `danny` fija las claves definitivas.

export const HOY = '2026-12-11';

// ── Vista y permisos de la maqueta ───────────────────────────────────────────────────────────────────────

const q = new URLSearchParams(location.search);
export const VISTA = q.get('vista') ?? 'lista';
/** `&permisos=lectura`: el usuario tiene `informes.ver`, `informes.modelos.ver` y `clientes_360.ver`, nada más. */
const LECTURA = q.get('permisos') === 'lectura';
export const PUEDE = {
  generar: !LECTURA,          // informes.generar (generar, editar hallazgos, confirmar)
  gestionarModelos: !LECTURA, // informes.modelos.gestionar
  editarRutina: !LECTURA,     // clients.clientes_360.editar_rutina
};

export const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── Fechas ───────────────────────────────────────────────────────────────────────────────────────────────

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function fecha(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MESES[m - 1]} ${y}`;
}
/** «1 – 30 nov 2026», «Noviembre 2026» si es un mes calendario completo. */
export function periodo(desde: string, hasta: string): string {
  const [y1, m1, d1] = desde.split('-').map(Number);
  const [y2, m2, d2] = hasta.split('-').map(Number);
  const finDeMes = new Date(y2, m2, 0).getDate();
  if (y1 === y2 && m1 === m2 && d1 === 1 && d2 === finDeMes) return `${MESES_LARGOS[m1 - 1][0].toUpperCase()}${MESES_LARGOS[m1 - 1].slice(1)} ${y1}`;
  if (y1 === y2 && m1 === m2) return `${d1} – ${d2} ${MESES[m1 - 1]} ${y1}`;
  if (y1 === y2) return `${d1} ${MESES[m1 - 1]} – ${d2} ${MESES[m2 - 1]} ${y1}`;
  return `${fecha(desde)} – ${fecha(hasta)}`;
}
export const fmt = (n: number) => n.toLocaleString('es-CO');

// ── Catálogos (propuesta) ────────────────────────────────────────────────────────────────────────────────

export interface Seccion {
  clave: string; etiqueta: string; descripcion: string;
  /** Siempre sale y no se puede quitar (pregunta P-B5). */
  fija?: boolean;
  /** Hoy FLITO no tiene la fuente: sale con «Sin dato en FLITO» y el motivo (decisión Q-2). */
  sinFuente?: string;
}
export const SECCIONES: Seccion[] = [
  { clave: 'portada', etiqueta: 'Portada', descripcion: 'Cliente, periodo y fecha de generación.', fija: true },
  { clave: 'indicadores', etiqueta: 'Indicadores clave', descripcion: 'Las cifras del periodo que elija abajo.' },
  { clave: 'vision_general', etiqueta: 'Visión general', descripcion: 'Dónde están hoy los trámites creados en el periodo.' },
  { clave: 'ans_por_tipo', etiqueta: 'Tiempos de servicio por tipo de trámite', descripcion: 'Mediana y 9 de cada 10, por tipo. Nunca por persona.' },
  { clave: 'por_ot', etiqueta: 'Trámites creados (por OT)', descripcion: 'Órdenes de trámite creadas en el periodo, por semana o por mes.' },
  { clave: 'tipos_tramite', etiqueta: 'Tipos de trámite', descripcion: 'Cuántos trámites de cada tipo.' },
  { clave: 'causales_rechazo', etiqueta: 'Causales de rechazo', descripcion: 'Por qué rechazó el organismo.', sinFuente: 'FLITO todavía no registra la causal del rechazo.' },
  { clave: 'identidad', etiqueta: 'Identidad FLIT 2.0', descripcion: 'Indicadores de la identidad de servicio.', sinFuente: 'FLITO todavía no tiene la fuente de estos indicadores.' },
  { clave: 'hallazgos', etiqueta: 'Hallazgos y recomendaciones', descripcion: 'Texto que propone la IA y usted revisa antes de enviar.' },
  { clave: 'notas', etiqueta: 'Notas metodológicas', descripcion: 'Cómo se calcula cada cifra del informe.' },
];
export const etiquetaSeccion = (c: string) => SECCIONES.find((s) => s.clave === c)?.etiqueta ?? c;

export interface Indicador { clave: string; etiqueta: string }
export const INDICADORES: Indicador[] = [
  { clave: 'creados', etiqueta: 'Trámites creados' },
  { clave: 'aprobados', etiqueta: 'Trámites aprobados' },
  { clave: 'tasa', etiqueta: 'Tasa de aprobación' },
  { clave: 'mediana', etiqueta: 'Días a aprobación (mediana)' },
  { clave: 'p90', etiqueta: 'Días a aprobación (9 de cada 10)' },
  { clave: 'rechazados', etiqueta: 'Rechazados por el organismo' },
  { clave: 'soat', etiqueta: 'SOAT pagados' },
  { clave: 'impuestos', etiqueta: 'Impuestos vehiculares pagados' },
];

// ── Clientes (los activos de Cliente 360) ────────────────────────────────────────────────────────────────

export interface Cliente { id: number; nombre: string; padre?: string; hijas?: string[]; sinDatosFiscales?: boolean }
export const CLIENTES: Cliente[] = [
  { id: 401, nombre: 'Concesionario Demo Norte', hijas: ['Demo Norte Renting', 'Demo Norte Leasing'] },
  { id: 402, nombre: 'Demo Norte Renting', padre: 'Concesionario Demo Norte' },
  { id: 403, nombre: 'Demo Norte Leasing', padre: 'Concesionario Demo Norte' },
  { id: 404, nombre: 'Concesionario Demo Sur' },
  { id: 405, nombre: 'Flota Ejemplo Andina' },
  { id: 406, nombre: 'Renting Demo Pacífico' },
  { id: 407, nombre: 'Motos Demo Llanos' },
  { id: 408, nombre: 'Importadora Demo Caribe', sinDatosFiscales: true },
  { id: 409, nombre: 'Vehículos Demo Centro' },
  { id: 410, nombre: 'Leasing Ejemplo Oriente' },
];
export const cliente = (id: number) => CLIENTES.find((c) => c.id === id) ?? CLIENTES[0];

// ── Modelos ──────────────────────────────────────────────────────────────────────────────────────────────

export interface Modelo {
  id: string; nombre: string; secciones: string[]; indicadores: string[];
  requiereRevision: boolean; permiteProgramacion: boolean;
  /** Programaciones que lo usan (en el PR b siempre 0; el copy existe para el PR c). */
  programaciones: number;
  actualizadoEn: string; actualizadoPor: string;
}
const TODAS = SECCIONES.map((s) => s.clave);
export const MODELOS: Modelo[] = [
  { id: 'm1', nombre: 'Informe mensual completo', secciones: TODAS, indicadores: INDICADORES.map((i) => i.clave), requiereRevision: true, permiteProgramacion: true, programaciones: 0, actualizadoEn: '2026-12-02', actualizadoPor: 'Operador Demo' },
  { id: 'm2', nombre: 'Resumen ejecutivo', secciones: ['portada', 'indicadores', 'vision_general', 'hallazgos'], indicadores: ['creados', 'aprobados', 'tasa', 'mediana'], requiereRevision: false, permiteProgramacion: true, programaciones: 0, actualizadoEn: '2026-11-28', actualizadoPor: 'Analista Demo' },
  { id: 'm3', nombre: 'Seguimiento de tiempos', secciones: ['portada', 'indicadores', 'ans_por_tipo', 'por_ot', 'tipos_tramite', 'notas'], indicadores: ['mediana', 'p90', 'rechazados'], requiereRevision: false, permiteProgramacion: false, programaciones: 0, actualizadoEn: '2026-11-20', actualizadoPor: 'Operador Demo' },
];

// ── Informes ─────────────────────────────────────────────────────────────────────────────────────────────

export type EstadoInforme = 'generado' | 'por_revisar' | 'enviado' | 'error_envio';
export type OrigenHallazgos = 'ia' | 'editado' | 'sin_ia';
export interface Informe {
  id: string; clienteId: number; modeloId: string; modeloNombre: string; desde: string; hasta: string;
  estado: EstadoInforme; origen: 'manual' | 'programado'; generadoEn: string; generadoPor: string | null;
  version: number; hallazgos: string; hallazgosOrigen: OrigenHallazgos; editadoPor?: string; editadoEn?: string;
  confirmadoPor?: string; confirmadoEn?: string; secciones: string[]; indicadores: string[];
}

export const HALLAZGOS_IA = [
  'En noviembre se crearon 612 trámites, un 8 % más que en octubre, y se aprobaron 431 (70 %).',
  'La mediana de días de creación a aprobación bajó de 4,1 a 3,4 días. El traspaso sigue siendo el tipo más lento: 9 de cada 10 se aprueban en 11 días o menos.',
  'Los trámites rechazados por el organismo fueron 21 (3 %), casi todos en matrícula inicial.',
  '',
  'Recomendaciones',
  '1. Revisar con el organismo de Itagüí los traspasos que pasan de 7 días.',
  '2. Enviar completos los documentos de matrícula inicial para bajar los rechazos.',
].join('\n');

function inf(id: string, clienteId: number, m: Modelo, desde: string, hasta: string, estado: EstadoInforme, generadoEn: string, extra: Partial<Informe> = {}): Informe {
  return {
    id, clienteId, modeloId: m.id, modeloNombre: m.nombre, desde, hasta, estado, origen: 'manual', generadoEn,
    generadoPor: 'Operador Demo', version: 1, hallazgos: HALLAZGOS_IA, hallazgosOrigen: 'ia',
    secciones: m.secciones, indicadores: m.indicadores, ...extra,
  };
}
const [M1, M2, M3] = MODELOS;
export const INFORMES: Informe[] = [
  inf('i14', 401, M1, '2026-11-01', '2026-11-30', 'por_revisar', '2026-12-11T14:58:00Z'),
  inf('i13', 404, M1, '2026-11-01', '2026-11-30', 'por_revisar', '2026-12-11T13:20:00Z', { hallazgos: '', hallazgosOrigen: 'sin_ia' }),
  inf('i12', 405, M2, '2026-11-01', '2026-11-30', 'generado', '2026-12-10T21:05:00Z', { generadoPor: 'Analista Demo' }),
  inf('i11', 406, M2, '2026-11-01', '2026-11-30', 'generado', '2026-12-10T16:44:00Z', { version: 3, hallazgosOrigen: 'editado', editadoPor: 'Operador Demo', editadoEn: '2026-12-10T17:02:00Z' }),
  inf('i10', 401, M3, '2026-10-01', '2026-11-30', 'generado', '2026-12-09T15:10:00Z'),
  inf('i09', 409, M1, '2026-11-01', '2026-11-30', 'generado', '2026-12-05T19:31:00Z', { confirmadoPor: 'Analista Demo', confirmadoEn: '2026-12-05T20:02:00Z', version: 2, hallazgosOrigen: 'editado' }),
  inf('i08', 410, M2, '2026-11-01', '2026-11-30', 'generado', '2026-12-03T14:12:00Z'),
  inf('i07', 407, M3, '2026-11-01', '2026-11-15', 'generado', '2026-11-18T13:00:00Z', { generadoPor: 'Analista Demo' }),
  inf('i06', 402, M2, '2026-10-01', '2026-10-31', 'generado', '2026-11-04T15:40:00Z'),
  inf('i05', 401, M1, '2026-10-01', '2026-10-31', 'generado', '2026-11-03T14:25:00Z', { confirmadoPor: 'Operador Demo', confirmadoEn: '2026-11-03T15:00:00Z' }),
];
/** Las que el PR c añade a la lista (envío por correo). Se ven con `?vista=lista-c`. */
export const INFORMES_C: Informe[] = [
  { ...inf('i04', 404, M1, '2026-10-01', '2026-10-31', 'enviado', '2026-11-03T13:10:00Z'), origen: 'programado', generadoPor: null },
  { ...inf('i03', 405, M2, '2026-10-01', '2026-10-31', 'error_envio', '2026-11-02T12:00:00Z'), origen: 'programado', generadoPor: null },
];

export const ESTADOS: Record<EstadoInforme, { texto: string; tone: 'warning' | 'active' | 'success' | 'danger' }> = {
  por_revisar: { texto: 'Por revisar', tone: 'warning' },
  generado: { texto: 'Generado', tone: 'active' },
  enviado: { texto: 'Enviado', tone: 'success' },
  error_envio: { texto: 'Error de envío', tone: 'danger' },
};

// ── Cifras del PDF (agregados del periodo; sin gestores ni PII) ──────────────────────────────────────────

export const DATOS_PDF = {
  kpis: { creados: 612, aprobados: 431, tasa: '70 %', mediana: '3,4 días', p90: '9,0 días', rechazados: 21, soat: 455, impuestos: 318 } as Record<string, string | number>,
  anterior: { creados: 566, aprobados: 402, mediana: '4,1 días' },
  etapas: [['Borrador', 48], ['Enviado a OT', 22], ['Asignado', 41], ['Entregado', 70], ['Aprobado', 431]] as [string, number][],
  porTipo: [
    ['Matrícula inicial', 388, 352, '2,9', '6,0'],
    ['Traspaso', 141, 52, '6,8', '11,0'],
    ['Levantamiento de prenda', 47, 19, '3,6', '7,5'],
    ['Duplicado de placa', 36, 8, '5,0', '9,0'],
  ] as [string, number, number, string, string][],
  semanas: [['3–9 nov', 131], ['10–16 nov', 158], ['17–23 nov', 162], ['24–30 nov', 161]] as [string, number][],
};

// ── Su día en Operaciones ────────────────────────────────────────────────────────────────────────────────

export interface FilaRutina {
  id: string; hora: string; tarea: string; responsable: 'flito' | 'operaciones';
  /** Solo las derivadas: de dónde salen (no se editan). */
  origen?: string;
  orden: number;
}
export const RUTINA_FLITO: FilaRutina[] = [
  { id: 'f1', hora: '07:00', tarea: 'Enviar los soportes de SOAT e impuestos del día anterior', responsable: 'flito', origen: 'Envío de soportes · Concesionario Demo Norte', orden: 0 },
  { id: 'f2', hora: '07:00', tarea: 'Enviar los soportes de SOAT e impuestos del día anterior', responsable: 'flito', origen: 'Envío de soportes · Demo Norte Renting', orden: 0 },
  { id: 'f3', hora: '14:00', tarea: 'Enviar los soportes de SOAT e impuestos de la mañana', responsable: 'flito', origen: 'Envío de soportes · Concesionario Demo Norte', orden: 0 },
];
export const RUTINA_OPERACIONES: FilaRutina[] = [
  { id: 'o1', hora: '08:00', tarea: 'Revisar los trámites retenidos y llamar al asesor del concesionario', responsable: 'operaciones', orden: 1 },
  { id: 'o2', hora: '08:00', tarea: 'Pedir al organismo de Itagüí respuesta de los radicados con más de 3 días', responsable: 'operaciones', orden: 2 },
  { id: 'o3', hora: '11:30', tarea: 'Confirmar con el cliente las matrículas que se entregan mañana', responsable: 'operaciones', orden: 1 },
  { id: 'o4', hora: '16:00', tarea: 'Cerrar el día: borradores abandonados y SOAT sin soporte', responsable: 'operaciones', orden: 1 },
];
