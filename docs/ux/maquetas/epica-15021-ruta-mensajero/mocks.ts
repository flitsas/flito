// Datos 100 % SINTÉTICOS de la maqueta «Ruta del mensajero» (Épica #15021, bloque 2). Placas de la serie ZZ; organismos,
// compañías, proveedores y personas inventados (los mismos nombres que la maqueta del bloque 1). Nada sale de una base real.
//
// Vistas del mensajero (?vista=…): ruta · parada · parada-lista · extra · extra-resultados · faltan · nada-recogido ·
//   cierre · cierre-flit · cierre-listo · cierre-error · cerrada · cerrada-offline · offline · conflictos ·
//   cargando · error · vacio
// Vistas de Operaciones: ops-novedades · ops-resolver · ops-destino · ops-motivos
const q = new URLSearchParams(location.search);
export const VISTA = q.get('vista') ?? 'ruta';
export const DE_OPERACIONES = VISTA.startsWith('ops-');

export const FECHA = 'lunes 14 de diciembre';
export const MENSAJERO = 'Ana Prueba';
export const PROVEEDOR = 'Logística Andina';
export const OPERADOR = 'Operador Demo';

export type TipoDoc = 'licencia' | 'placa';
export type Marca = 'pendiente' | 'recogido' | 'no_estaba';
export type Destino = 'flit' | 'cliente';
/** Resultado del extra tal como lo pinta la pantalla. `excluido` = `enlazado` con «lo físico manda». */
export type ResultadoExtra = 'enlazado' | 'excluido' | 'reubicado' | 'duplicado' | 'pendiente_tramite' | 'por_revisar';

export interface Compania { id: string; nombre: string; destino: Destino }
export interface Item { id: string; placa: string; tipo: TipoDoc; compania: string; marca: Marca; sinEnviar?: boolean }
export interface Extra { id: string; placa: string; tipo: TipoDoc; compania: string | null; resultado: ResultadoExtra }
export interface Parada {
  id: string; organismo: string; recogida: number; hora: string; items: Item[]; extras: Extra[];
  cierreSinEnviar?: boolean;
}
export interface Entrega { id: string; compania: string; aFlit: boolean; placas: string[]; direccion?: string }
export interface Conflicto {
  id: string; tipo: 'reasignada' | 'devuelto';
  organismo: string; recogida: number; placa?: string; recogidos?: string[]; noEstaban?: string[];
}
export interface Motivo { id: string; nombre: string; activo: boolean; sistema?: boolean }

/** Las dos compañías de Logística Andina, el proveedor de Ana Prueba. Leasing va a FLIT (por defecto); Renting, directo. */
export const COMPANIAS: Compania[] = [
  { id: 'leasing', nombre: 'Leasing Prueba S.A.', destino: 'flit' },
  { id: 'renting', nombre: 'Renting Ejemplo S.A.S.', destino: 'cliente' },
];
export const nombreCompania = (id: string | null) => COMPANIAS.find((c) => c.id === id)?.nombre ?? 'Sin compañía';
export const destinoDe = (id: string): Destino => COMPANIAS.find((c) => c.id === id)?.destino ?? 'flit';

/** Motivos de llegada activos que ve el mensajero al pasar por FLIT. El de sistema no se ofrece (pregunta P7). */
export const MOTIVOS: Motivo[] = [
  { id: 'm-pidio', nombre: 'El cliente pidió pasar por FLIT', activo: true },
  { id: 'm-novedad', nombre: 'Documento con novedad', activo: true },
  { id: 'm-cerrada', nombre: 'Dirección de entrega cerrada', activo: true },
  { id: 'm-reprog', nombre: 'Entrega reprogramada', activo: false },
  { id: 'm-sistema', nombre: 'Ruta por FLIT', activo: true, sistema: true },
];
export const MOTIVOS_MENSAJERO = MOTIVOS.filter((m) => m.activo && !m.sistema);

const item = (id: string, placa: string, compania: string, marca: Marca = 'pendiente'): Item =>
  ({ id, placa, tipo: 'licencia', compania, marca });

/** Parada 1: Tránsito de Loma Verde, recogida 1. Nueve licencias de las dos compañías (aparece «Buscar placa»). */
function itemsLomaVerde(): Item[] {
  const todo = ['cierre', 'cierre-flit', 'cierre-listo', 'cierre-error', 'cerrada', 'cerrada-offline', 'parada-lista'].includes(VISTA);
  const nada = VISTA === 'nada-recogido';
  const base: Array<[string, string, Marca, Marca]> = [
    // [placa, compañía, marca en las vistas «en curso», marca en las vistas «todo marcado»]
    ['ZZC302', 'leasing', 'recogido', 'recogido'],
    ['ZZC308', 'leasing', 'recogido', 'recogido'],
    ['ZZC311', 'renting', 'recogido', 'recogido'],
    ['ZZC314', 'renting', 'no_estaba', 'recogido'],
    ['ZZC325', 'leasing', 'pendiente', 'recogido'],
    ['ZZC333', 'renting', 'pendiente', 'recogido'],
    ['ZZC339', 'renting', 'pendiente', 'recogido'],
    ['ZZC342', 'renting', 'pendiente', 'no_estaba'],
    ['ZZC346', 'renting', 'pendiente', 'no_estaba'],
  ];
  return base.map(([placa, cia, enCurso, completo], i) =>
    item(`lv-${i}`, placa, cia, nada ? 'pendiente' : todo ? completo : enCurso));
}

const EXTRAS_RESULTADOS: Extra[] = [
  { id: 'x1', placa: 'ZZC305', tipo: 'licencia', compania: 'leasing', resultado: 'reubicado' },
  { id: 'x2', placa: 'ZZC340', tipo: 'licencia', compania: 'renting', resultado: 'excluido' },
  { id: 'x3', placa: 'ZZC349', tipo: 'licencia', compania: 'leasing', resultado: 'enlazado' },
  { id: 'x4', placa: 'ZZC290', tipo: 'licencia', compania: 'renting', resultado: 'duplicado' },
  { id: 'x5', placa: 'ZZK901', tipo: 'licencia', compania: null, resultado: 'pendiente_tramite' },
];

export function paradasIniciales(): Parada[] {
  if (VISTA === 'vacio') return [];
  const extras = VISTA === 'extra-resultados' ? EXTRAS_RESULTADOS
    : ['parada-lista', 'cierre', 'cierre-flit', 'cierre-listo', 'cierre-error', 'cerrada', 'cerrada-offline'].includes(VISTA)
      ? [EXTRAS_RESULTADOS[2]] : [];
  const lv = itemsLomaVerde();
  if (VISTA === 'offline') { lv[4].marca = 'recogido'; lv[4].sinEnviar = true; lv[5].marca = 'recogido'; lv[5].sinEnviar = true; }
  const paradas: Parada[] = [
    { id: 'p1', organismo: 'Tránsito de Loma Verde', recogida: 1, hora: '9:10 a. m.', items: lv, extras },
    {
      id: 'p2', organismo: 'Tránsito de Valle Claro', recogida: 1, hora: '9:10 a. m.', extras: [],
      items: [item('vc-1', 'ZZA101', 'renting'), item('vc-2', 'ZZA104', 'renting'), item('vc-3', 'ZZA123', 'leasing'), item('vc-4', 'ZZA126', 'leasing')],
    },
    {
      id: 'p3', organismo: 'Tránsito de Loma Verde', recogida: 3, hora: '12:35 p. m.', extras: [],
      items: [item('lv3-1', 'ZZC352', 'leasing'), item('lv3-2', 'ZZC355', 'renting')],
    },
  ];
  if (VISTA === 'offline') {
    paradas.push({
      id: 'p4', organismo: 'Tránsito de Santa Brisa', recogida: 1, hora: '9:10 a. m.', extras: [], cierreSinEnviar: true,
      items: [item('sb-1', 'ZZD402', 'renting', 'recogido'), item('sb-2', 'ZZD407', 'leasing', 'recogido'), item('sb-3', 'ZZD411', 'leasing', 'no_estaba')],
    });
  }
  return paradas;
}

/** Lo que ya cerró en la mañana (Tránsito de Puerto Arena): sus lotes están en «Entregas». */
export function entregasIniciales(): Entrega[] {
  if (VISTA === 'vacio') return [];
  return [
    { id: 'e1', compania: 'Leasing Prueba S.A.', aFlit: true, placas: ['ZZB215', 'ZZB221'] },
    { id: 'e2', compania: 'Renting Ejemplo S.A.S.', aFlit: false, placas: ['ZZB204', 'ZZB207', 'ZZB210'], direccion: 'Carrera Ficticia 10 # 20-30, Ciudad Demo' },
  ];
}

export function conflictosIniciales(): Conflicto[] {
  if (VISTA !== 'conflictos') return [];
  return [
    {
      id: 'c1', tipo: 'reasignada', organismo: 'Tránsito de Santa Brisa', recogida: 1,
      recogidos: ['ZZD402', 'ZZD407', 'ZZD411'], noEstaban: ['ZZD415'],
    },
    { id: 'c2', tipo: 'devuelto', organismo: 'Tránsito de Valle Claro', recogida: 1, placa: 'ZZA104' },
  ];
}

// ─────────── Operaciones ───────────

export type TipoNovedad = 'duplicado' | 'recogido_excluido' | 'extra_sin_tramite' | 'extra_reubicado';
export interface Novedad {
  id: string; tipo: TipoNovedad; placa: string; tipoDoc: TipoDoc; tramite: string | null; compania: string | null;
  organismo: string; mensajero: string; cuando: string; quePaso: string;
}

export const NOVEDADES: Novedad[] = [
  {
    id: 'n1', tipo: 'duplicado', placa: 'ZZC290', tipoDoc: 'licencia', tramite: 'Traspaso 48186', compania: 'Renting Ejemplo S.A.S.',
    organismo: 'Tránsito de Loma Verde', mensajero: MENSAJERO, cuando: '10:41 a. m.',
    quePaso: 'Ya se había recogido el 11 dic. (recogida 2, Bruno Ejemplo). No entró a la OT: revise si es un papel repetido.',
  },
  {
    id: 'n2', tipo: 'recogido_excluido', placa: 'ZZC340', tipoDoc: 'licencia', tramite: 'Traspaso 48230', compania: 'Renting Ejemplo S.A.S.',
    organismo: 'Tránsito de Loma Verde', mensajero: MENSAJERO, cuando: '10:32 a. m.',
    quePaso: 'Estaba en «Lo gestiona el cliente» (Operador Demo, 11 dic.). Como el mensajero la recogió, salió de ahí y va en su OT.',
  },
  {
    id: 'n3', tipo: 'extra_sin_tramite', placa: 'ZZK901', tipoDoc: 'licencia', tramite: null, compania: null,
    organismo: 'Tránsito de Loma Verde', mensajero: MENSAJERO, cuando: '10:44 a. m.',
    quePaso: 'No tiene un trámite aprobado. Quedó en «LT pendientes» para asignarle uno o devolverla.',
  },
  {
    id: 'n4', tipo: 'extra_reubicado', placa: 'ZZC305', tipoDoc: 'licencia', tramite: 'Traspaso 48229', compania: 'Leasing Prueba S.A.',
    organismo: 'Tránsito de Loma Verde', mensajero: MENSAJERO, cuando: '10:30 a. m.',
    quePaso: 'Estaba en la OT de Bruno Ejemplo (recogida 2). Ana Prueba la recogió primero y pasó a su OT.',
  },
];

/** Avance de las OT en las tarjetas de «Hoy» (cifras que ya trae `OtRecogidaDto`). */
export interface OtAvance { organismo: string; estado: 'enviada' | 'iniciada' | 'cerrada' | 'liberada'; esperados: number; recogidos: number; noEstaba: number; iniciadaEn?: string }
export interface RecogidaHoy { numero: number; hora: string; documentos: number; mensajeros: Array<{ nombre: string; ots: OtAvance[] }> }

export const RECOGIDAS_HOY: RecogidaHoy[] = [
  {
    numero: 1, hora: '9:10 a. m.', documentos: 20,
    mensajeros: [{
      nombre: 'Ana Prueba',
      ots: [
        { organismo: 'Tránsito de Loma Verde', estado: 'iniciada', esperados: 9, recogidos: 3, noEstaba: 1, iniciadaEn: '10:05 a. m.' },
        { organismo: 'Tránsito de Valle Claro', estado: 'enviada', esperados: 4, recogidos: 0, noEstaba: 0 },
        { organismo: 'Tránsito de Puerto Arena', estado: 'cerrada', esperados: 7, recogidos: 5, noEstaba: 2, iniciadaEn: '9:40 a. m.' },
      ],
    }],
  },
  {
    numero: 2, hora: '11:40 a. m.', documentos: 2,
    mensajeros: [{ nombre: 'Bruno Ejemplo', ots: [{ organismo: 'Tránsito de Loma Verde', estado: 'enviada', esperados: 2, recogidos: 0, noEstaba: 0 }] }],
  },
  {
    numero: 3, hora: '12:35 p. m.', documentos: 2,
    mensajeros: [{ nombre: 'Ana Prueba', ots: [{ organismo: 'Tránsito de Loma Verde', estado: 'enviada', esperados: 2, recogidos: 0, noEstaba: 0 }] }],
  },
];

export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
export const lista = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
