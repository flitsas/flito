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
  enviar: !LECTURA,           // (c) accion.informes.enviar → informes.informe.enviar
  programar: !LECTURA,        // (c) accion.informes.programar → informes.programaciones.gestionar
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
  if (desde === hasta) return fecha(desde);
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
  /** (c) Programación que lo generó (solo `origen: 'programado'`). */
  programacionId?: string;
  /** (c) Último envío BUENO (D-c5: `enviado_en` se conserva aunque un reenvío falle). */
  ultimoEnvio?: { version: number; destinatarios: number; en: string };
  /** (c) Código del último error de envío (`error_codigo` del outbox), solo en `error_envio`. */
  errorEnvio?: CodigoErrorEnvio;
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
  { ...inf('i04', 404, M1, '2026-10-01', '2026-10-31', 'enviado', '2026-11-03T13:10:00Z'), origen: 'programado', generadoPor: null, programacionId: 'p2',
    confirmadoPor: 'Operador Demo', confirmadoEn: '2026-11-03T13:40:00Z', ultimoEnvio: { version: 1, destinatarios: 3, en: '2026-11-03T13:45:00Z' } },
  { ...inf('i03', 405, M2, '2026-07-01', '2026-09-30', 'error_envio', '2026-10-10T13:00:00Z'), origen: 'programado', generadoPor: null, programacionId: 'p3',
    confirmadoPor: 'Analista Demo', confirmadoEn: '2026-10-10T15:00:00Z', errorEnvio: 'INTENTOS_AGOTADOS' },
  // Editado DESPUÉS de enviarlo (D-c4): vuelve a «Generado» con la versión 2 sin enviar; el cliente tiene la 1.
  inf('i15', 406, M2, '2026-10-01', '2026-10-31', 'generado', '2026-11-04T14:00:00Z', {
    version: 2, hallazgosOrigen: 'editado', editadoPor: 'Operador Demo', editadoEn: '2026-12-10T15:20:00Z',
    ultimoEnvio: { version: 1, destinatarios: 2, en: '2026-11-04T15:10:00Z' } }),
  // Programado y ya confirmado: «Enviar al cliente» abre prellenado con la programación (D-c1).
  { ...inf('i16', 404, M2, '2026-12-10', '2026-12-10', 'generado', '2026-12-11T11:00:00Z'), origen: 'programado', generadoPor: null, programacionId: 'p2',
    confirmadoPor: 'Operador Demo', confirmadoEn: '2026-12-11T13:30:00Z' },
  // Programado recién generado: nace «Por revisar» (ADR-0061 punto 8; nada sale solo).
  { ...inf('i17', 401, M1, '2026-11-01', '2026-11-30', 'por_revisar', '2026-12-05T12:00:00Z'), origen: 'programado', generadoPor: null, programacionId: 'p1' },
];
export const informePorId = (id: string | undefined) => [...INFORMES, ...INFORMES_C].find((i) => i.id === id);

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
/** (c) Programaciones DIARIAS, activas y con modelo válido de la concesión (§4.4 del diseño): una fila «FLITO lo hace». */
export const RUTINA_FLITO_C: FilaRutina[] = [
  { id: 'fi1', hora: '06:00', tarea: 'Preparar el informe diario «Resumen ejecutivo» para revisar', responsable: 'flito', origen: 'Programaciones de informes · Demo Norte Renting', orden: 0 },
];
export const RUTINA_OPERACIONES: FilaRutina[] = [
  { id: 'o1', hora: '08:00', tarea: 'Revisar los trámites retenidos y llamar al asesor del concesionario', responsable: 'operaciones', orden: 1 },
  { id: 'o2', hora: '08:00', tarea: 'Pedir al organismo de Itagüí respuesta de los radicados con más de 3 días', responsable: 'operaciones', orden: 2 },
  { id: 'o3', hora: '11:30', tarea: 'Confirmar con el cliente las matrículas que se entregan mañana', responsable: 'operaciones', orden: 1 },
  { id: 'o4', hora: '16:00', tarea: 'Cerrar el día: borradores abandonados y SOAT sin soporte', responsable: 'operaciones', orden: 1 },
];

// ── (c) Envío por correo ─────────────────────────────────────────────────────────────────────────────────

/** `error_codigo` del outbox (código propio, nunca el texto del servidor SMTP). */
/** = `CODIGOS_ERROR_ENVIO_INFORME` de shared-types. `ERROR_SMTP` / `ERROR_S3` son transitorios (envío aún pendiente). */
export type CodigoErrorEnvio = 'ERROR_SMTP' | 'ERROR_S3' | 'INTENTOS_AGOTADOS' | 'SMTP_RECHAZO_TAMANO' | 'PDF_NO_DISPONIBLE' | 'PDF_FORMATO_INVALIDO' | 'VERSION_CAMBIADA';
/** Copy de la tarjeta de estado por código (UX §17.3). */
export const COPY_ERROR_ENVIO: Record<CodigoErrorEnvio, string> = {
  ERROR_SMTP: 'No pudimos entregar el correo.',
  ERROR_S3: 'No pudimos leer el PDF para adjuntarlo.',
  INTENTOS_AGOTADOS: 'No pudimos entregar el correo después de 5 intentos.',
  SMTP_RECHAZO_TAMANO: 'El servidor de correo rechazó el mensaje porque el PDF es muy pesado.',
  PDF_NO_DISPONIBLE: 'No encontramos el PDF para adjuntarlo.',
  PDF_FORMATO_INVALIDO: 'El archivo guardado no es un PDF válido, así que no lo adjuntamos.',
  VERSION_CAMBIADA: 'El informe cambió antes de que saliera el correo.',
};

export type FuentePropuesta = 'programacion' | 'ultimo_envio_informe' | 'ultimo_envio_cliente' | 'plantilla';
export interface PropuestaEnvio { para: string[]; cc: string[]; asunto: string; cuerpo: string; fuente: FuentePropuesta }

export const ASUNTO_POR_DEFECTO = 'Informe de operación — {cliente} — {periodo}';
export const CUERPO_POR_DEFECTO = [
  'Buenos días:',
  '',
  'Adjuntamos el informe de operación de {cliente} del {periodo}. Ahí encuentra los indicadores del periodo, los tiempos de servicio por tipo de trámite y nuestros hallazgos y recomendaciones.',
  '',
  'Si tiene preguntas, escríbale a su asesor de FLIT: este correo no recibe respuestas.',
  '',
  'Cordialmente,',
  'Equipo de Operaciones FLIT',
].join('\n');

/** «1 al 30 de noviembre de 2026» · «10 de diciembre de 2026» · «1 de octubre al 31 de diciembre de 2026» (Q-c9). */
export function periodoLargo(desde: string, hasta: string): string {
  const [y1, m1, d1] = desde.split('-').map(Number);
  const [y2, m2, d2] = hasta.split('-').map(Number);
  if (desde === hasta) return `${d1} de ${MESES_LARGOS[m1 - 1]} de ${y1}`;
  if (y1 === y2 && m1 === m2) return `${d1} al ${d2} de ${MESES_LARGOS[m1 - 1]} de ${y1}`;
  if (y1 === y2) return `${d1} de ${MESES_LARGOS[m1 - 1]} al ${d2} de ${MESES_LARGOS[m2 - 1]} de ${y1}`;
  return `${d1} de ${MESES_LARGOS[m1 - 1]} de ${y1} al ${d2} de ${MESES_LARGOS[m2 - 1]} de ${y2}`;
}
export const VARIABLES = ['{cliente}', '{periodo}', '{desde}', '{hasta}'];
/** Sustituye las variables en una sola pasada (lo hace el API; la UI solo lo usa para la línea «Así se verá»). */
export function renderPlantilla(t: string, c: string, desde: string, hasta: string): string {
  const v: Record<string, string> = { '{cliente}': c, '{periodo}': periodoLargo(desde, hasta), '{desde}': fecha(desde), '{hasta}': fecha(hasta) };
  return t.replace(/\{(cliente|periodo|desde|hasta)\}/g, (m) => v[m]);
}
/** Variables desconocidas de una plantilla («{mes}»), para el error en línea. */
export const variablesInvalidas = (t: string) => [...t.matchAll(/\{[^{}]*\}/g)].map((m) => m[0]).filter((x) => !VARIABLES.includes(x));
/** Nombre opaco del adjunto (S-c1). */
export const nombreAdjunto = (i: { desde: string; hasta: string }) => `Informe-${i.desde}_${i.hasta}.pdf`;

export const CORREOS = {
  centro: ['gerencia@vehiculos-centro.example', 'compras@vehiculos-centro.example'],
  centroCc: ['asesor.centro@flit-demo.example'],
  sur: ['operaciones@demo-sur.example', 'gerencia@demo-sur.example'],
  surCc: ['asesor.sur@flit-demo.example'],
};

// ── (c) Programaciones ───────────────────────────────────────────────────────────────────────────────────

export type Frecuencia = 'diaria' | 'mensual' | 'trimestral' | 'semestral' | 'anual';
export const FRECUENCIAS: { valor: Frecuencia; etiqueta: string; cubre: string }[] = [
  { valor: 'diaria', etiqueta: 'Diaria', cubre: 'Cada informe cubre el día anterior.' },
  { valor: 'mensual', etiqueta: 'Mensual', cubre: 'Cada informe cubre el mes anterior completo.' },
  { valor: 'trimestral', etiqueta: 'Trimestral', cubre: 'Cada informe cubre el trimestre anterior completo (cortes en enero, abril, julio y octubre).' },
  { valor: 'semestral', etiqueta: 'Semestral', cubre: 'Cada informe cubre el semestre anterior completo (cortes en enero y julio).' },
  { valor: 'anual', etiqueta: 'Anual', cubre: 'Cada informe cubre el año anterior completo (corte en enero).' },
];
export const horaLarga = (h: number) => `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? 'a. m.' : 'p. m.'}`;
/** «Todos los días, 6:00 a. m.» · «Día 5 de cada mes, 7:00 a. m.» … (sin la mayúscula inicial con `enFrase`). */
export function cuandoCorta(f: Frecuencia, dia: number | null, hora: number, enFrase = false): string {
  const h = horaLarga(hora);
  const t = f === 'diaria' ? `Todos los días, ${h}`
    : f === 'mensual' ? `Día ${dia} de cada mes, ${h}`
      : f === 'trimestral' ? `Día ${dia} de enero, abril, julio y octubre, ${h}`
        : f === 'semestral' ? `Día ${dia} de enero y julio, ${h}`
          : `Día ${dia} de enero de cada año, ${h}`;
  return enFrase ? t[0].toLowerCase() + t.slice(1) : t;
}
const MESES_DISPARO: Record<Exclude<Frecuencia, 'diaria'>, number[]> = {
  mensual: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], trimestral: [1, 4, 7, 10], semestral: [1, 7], anual: [1],
};
const SPAN: Record<Exclude<Frecuencia, 'diaria'>, number> = { mensual: 1, trimestral: 3, semestral: 6, anual: 12 };
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
/** Próximo disparo DESPUÉS de «ahora» (la maqueta vive el 11 dic 2026, 10:42) y el rango del corte (§4.4). */
export function proximoCorte(f: Frecuencia, dia: number | null, hora: number): { disparo: string; hora: number; desde: string; hasta: string } {
  const [Y, M, D] = HOY.split('-').map(Number);
  if (f === 'diaria') {
    const hoyAun = hora > 10;
    const base = new Date(Date.UTC(Y, M - 1, D + (hoyAun ? 0 : 1)));
    const ayer = new Date(base.getTime() - 86400000);
    const a = ayer.toISOString().slice(0, 10);
    return { disparo: base.toISOString().slice(0, 10), hora, desde: a, hasta: a };
  }
  const d = dia ?? 1;
  for (let k = 0; k < 30; k++) {
    const m0 = (M - 1 + k) % 12; const y = Y + Math.floor((M - 1 + k) / 12); const m = m0 + 1;
    if (!MESES_DISPARO[f].includes(m)) continue;
    if (k === 0 && (d < D || (d === D && hora <= 10))) continue;
    const ini = new Date(Date.UTC(y, m - 1 - SPAN[f], 1));
    const fin = new Date(Date.UTC(y, m - 1, 0));
    return { disparo: iso(y, m, d), hora, desde: ini.toISOString().slice(0, 10), hasta: fin.toISOString().slice(0, 10) };
  }
  throw new Error('sin disparo');
}

export type ResultadoCorte = 'generado' | 'ya_generado' | 'sin_datos' | 'cliente_sin_datos_fiscales' | 'cliente_no_disponible' | 'sin_modelo' | 'error_transitorio' | 'cortes_omitidos';
/** Copy del «Último resultado» (UX §18.3): chip corto + frase con qué hacer. */
export const RESULTADOS: Record<ResultadoCorte, { chip: string; tone: 'success' | 'neutral' | 'warning' | 'danger'; frase: string }> = {
  generado: { chip: 'Informe generado', tone: 'success', frase: 'Quedó por revisar.' },
  ya_generado: { chip: 'Ya estaba generado', tone: 'neutral', frase: 'El informe de ese periodo ya existía: no se creó otro.' },
  sin_datos: { chip: 'Sin datos', tone: 'neutral', frase: 'El cliente no tuvo operación en ese periodo: no se generó informe.' },
  cliente_sin_datos_fiscales: { chip: 'Cliente sin datos fiscales', tone: 'warning', frase: 'Falta el documento o el nombre del cliente. Complételos en Clientes.' },
  cliente_no_disponible: { chip: 'Cliente no disponible', tone: 'danger', frase: 'El cliente ya no existe en FLITO. Elimine esta programación.' },
  sin_modelo: { chip: 'Sin modelo válido', tone: 'warning', frase: 'Su modelo se eliminó. Edítela y elija otro para que vuelva a generar.' },
  error_transitorio: { chip: 'No se pudo generar', tone: 'warning', frase: 'Falló por un problema temporal. FLITO lo vuelve a intentar solo.' },
  cortes_omitidos: { chip: 'Cortes sin generar', tone: 'warning', frase: 'FLITO estuvo detenido y no generó algunos cortes. Para esos periodos use «Nuevo informe».' },
};

export interface Programacion {
  id: string; clienteId: number; modeloId: string | null; modeloNombre: string; modeloValido: boolean;
  frecuencia: Frecuencia; dia: number | null; hora: number; activa: boolean;
  para: string[]; cc: string[]; asunto: string; cuerpo: string;
  ultimoCorteEn: string | null; ultimoResultado: ResultadoCorte | null; ultimoInformeId: string | null;
}
function prog(id: string, clienteId: number, modelo: Modelo | null, frecuencia: Frecuencia, dia: number | null, hora: number, extra: Partial<Programacion> = {}): Programacion {
  return {
    id, clienteId, modeloId: modelo?.id ?? null, modeloNombre: modelo?.nombre ?? 'Informe trimestral de flota', modeloValido: !!modelo,
    frecuencia, dia, hora, activa: true, para: ['operaciones@cliente-demo.example'], cc: [], asunto: ASUNTO_POR_DEFECTO, cuerpo: CUERPO_POR_DEFECTO,
    ultimoCorteEn: null, ultimoResultado: null, ultimoInformeId: null, ...extra,
  };
}
export const PROGRAMACIONES: Programacion[] = [
  prog('p1', 401, M1, 'mensual', 5, 7, { para: ['gerencia@demo-norte.example', 'operaciones@demo-norte.example'], cc: ['asesor.norte@flit-demo.example'], ultimoCorteEn: '2026-12-05T12:00:00Z', ultimoResultado: 'generado', ultimoInformeId: 'i17' }),
  prog('p2', 404, M2, 'diaria', null, 6, { para: CORREOS.sur, cc: CORREOS.surCc, ultimoCorteEn: '2026-12-11T11:00:00Z', ultimoResultado: 'generado', ultimoInformeId: 'i16' }),
  prog('p3', 405, M2, 'trimestral', 10, 8, { ultimoCorteEn: '2026-10-10T13:00:00Z', ultimoResultado: 'generado', ultimoInformeId: 'i03' }),
  prog('p4', 408, M2, 'mensual', 1, 7, { ultimoCorteEn: '2026-12-01T12:00:00Z', ultimoResultado: 'cliente_sin_datos_fiscales' }),
  prog('p5', 406, null, 'mensual', 3, 7, { ultimoCorteEn: '2026-12-03T12:00:00Z', ultimoResultado: 'sin_modelo' }),
  prog('p6', 409, M1, 'mensual', 11, 6, { para: CORREOS.centro, cc: CORREOS.centroCc, ultimoCorteEn: null, ultimoResultado: 'error_transitorio' }),
  prog('p7', 410, M2, 'mensual', 2, 7, { ultimoCorteEn: '2026-12-02T12:00:00Z', ultimoResultado: 'sin_datos' }),
  prog('p8', 407, M2, 'semestral', 15, 9, { activa: false }),
  prog('p9', 402, M2, 'diaria', null, 6, { ultimoCorteEn: '2026-12-11T11:00:00Z', ultimoResultado: 'sin_datos' }),
];
