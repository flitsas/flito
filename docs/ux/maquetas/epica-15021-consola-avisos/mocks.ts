// Datos 100 % SINTÉTICOS de la maqueta «Consola por etapas y avisos» (Épica #15021, pieza B5U). DESCARTABLE.
// Personas de NOMBRES_DEMO, compañías de EMPRESAS_DEMO y proveedores de TRANSPORTADORAS_DEMO
// (apps/web/e2e/helpers/datos-demo.ts); placas de la serie ZZ; organismos inventados (los de las maquetas de los
// bloques 1 y 2); paquetería y guías inventadas. Nada sale de una base real.
//
// Vistas (?vista=…), todas con &tema=oscuro y, donde aplica, &rol=coordinador|compania:
//   Consola ........ hoy · hoy-lt · en-camino · en-flit · entregas · entregas-cerradas · entregas-cargando ·
//                    entregas-error · entregas-vacio · historial · historial-resultado · historial-tramites ·
//                    historial-cargando · historial-error · historial-vacio · historial-invalida ·
//                    config-menu · config-parametros · perdida
//   Campana ........ campana · campana-cargando · campana-error · campana-vacia · bitacora · bitacora-cargando ·
//                    bitacora-error · bitacora-vacia · bitacora-fin
//   Mensajero (375)  ruta-activar · ruta-activando · ruta-iphone · ruta-ios-viejo · ruta-no-soportado ·
//                    ruta-denegado · ruta-error · ruta-sin-senal · ruta-activo · ruta-pospuesto · ruta-campana · ruta-push
import type { NombreIcono } from '@/components/flit/kit/Icono';

const q = new URLSearchParams(location.search);
export const VISTA = q.get('vista') ?? 'hoy';

export type Rol = 'operaciones' | 'coordinador' | 'mensajero' | 'compania';
const rolParam = q.get('rol');
export const ROL: Rol = rolParam === 'coordinador' || rolParam === 'compania' || rolParam === 'mensajero'
  ? rolParam
  : VISTA.startsWith('ruta') ? 'mensajero' : 'operaciones';
export const ES_MENSAJERO = ROL === 'mensajero';
export const ES_COORDINADOR = ROL === 'coordinador';
export const ES_COMPANIA = ROL === 'compania';

export const HOY_LARGO = 'lunes 14 de diciembre';
export const OPERADORA = 'Laura Demo';
export const MENSAJERO_1 = 'Andrés Demo';
export const MENSAJERO_2 = 'Mensajero Demo';
export const PROV_NORTE = 'Transportes Demo Norte';
export const PROV_SUR = 'Mensajería Demo Sur';
export const CIA_NORTE = 'Concesionario Demo Norte';
export const CIA_SUR = 'Concesionario Demo Sur';
export const CIA_CENTRO = 'Concesionario Demo Centro';
export const ORG_LOMA = 'Tránsito de Loma Verde';
export const ORG_PUERTO = 'Tránsito de Puerto Arena';
export const ORG_SANTA = 'Tránsito de Santa Brisa';
export const PAQUETERIA = 'Paquetería Demo';

// ── Etapas ───────────────────────────────────────────────────────────────────────────────────────────
export type Etapa = 'hoy' | 'en-camino' | 'en-flit' | 'entregas' | 'historial';
export const ETAPAS: Array<{ id: Etapa; nombre: string }> = [
  { id: 'hoy', nombre: 'Hoy' },
  { id: 'en-camino', nombre: 'En camino' },
  { id: 'en-flit', nombre: 'En FLIT' },
  { id: 'entregas', nombre: 'Entregas' },
  { id: 'historial', nombre: 'Historial' },
];
/** Etapas por rol (función + enlace, §3 de la spec). La compañía no ve las de la recogida ni las de FLIT. */
export const etapasDelRol = (): Etapa[] => (ES_COMPANIA ? ['entregas', 'historial'] : ETAPAS.map((e) => e.id));

export type Config = 'parametros' | 'motivos' | 'viajes-adicionales' | 'direcciones';
export const CONFIG: Array<{ id: Config; nombre: string; detalle: string; icono: NombreIcono; soloOperaciones: boolean }> = [
  { id: 'parametros', nombre: 'Parámetros y festivos', detalle: 'Días de alerta, tipos con placa, organismos en ruta y festivos.', icono: 'calendario', soloOperaciones: false },
  { id: 'motivos', nombre: 'Motivos de llegada', detalle: 'Por qué un documento pasa por FLIT.', icono: 'lista', soloOperaciones: true },
  { id: 'viajes-adicionales', nombre: 'Viajes adicionales', detalle: 'Cargar viajes extra por placa, con su valor.', icono: 'ruta', soloOperaciones: true },
  { id: 'direcciones', nombre: 'Direcciones de entrega', detalle: 'La libreta de direcciones de cada compañía.', icono: 'marcador', soloOperaciones: false },
];
export const configDelRol = () => (ES_COMPANIA ? [] : CONFIG.filter((c) => !c.soloOperaciones || ROL === 'operaciones'));

/** Ruta inicial de la maqueta (las etapas viven en la URL, sin datos personales). */
export function rutaInicial(): string {
  if (ES_MENSAJERO) return '/flito/ruta';
  if (VISTA === 'hoy-lt') return '/flito/logistica/hoy/licencias-pendientes';
  if (VISTA === 'config-parametros') return '/flito/logistica/configuracion/parametros';
  if (VISTA.startsWith('en-camino')) return '/flito/logistica/en-camino';
  if (VISTA.startsWith('en-flit')) return '/flito/logistica/en-flit';
  if (VISTA.startsWith('entregas')) return '/flito/logistica/entregas';
  if (VISTA.startsWith('historial')) return '/flito/logistica/historial';
  if (ES_COMPANIA) return '/flito/logistica/entregas';
  return '/flito/logistica/hoy';
}

// ── Avisos ──────────────────────────────────────────────────────────────────────────────────────────
export type TipoAviso =
  | 'solicitud_retirada' | 'ot_asignada' | 'entrega_programada' | 'ot_cerrada' | 'novedad_recogida' | 'llegada_flit'
  | 'entregado' | 'alerta_sin_recoger' | 'alerta_ot_abierta' | 'alerta_en_flit';

/** Lo que trae `AvisoUsuarioDto` (variante de logística), más el día ya agrupado para la bitácora. */
export interface AvisoMock {
  id: string;
  tipo: TipoAviso;
  organismoNombre: string | null;
  companiaNombre: string | null;
  cantidad: number | null;
  /** Hora relativa ya formateada («hace 5 min», «7:00 a. m.», «ayer, 4:10 p. m.»). */
  cuando: string;
  /** Grupo de la bitácora («Hoy», «Ayer», «jueves 10 de diciembre»). */
  dia: string;
  visto: boolean;
}

const docs = (n: number) => (n === 1 ? '1 documento' : `${n} documentos`);
const tiene = (n: number) => (n === 1 ? 'tiene' : 'tienen');

/** Adónde lleva cada aviso en la campana (la UI lo resuelve por tipo; el push del mensajero abre «Mi ruta»). */
export const DESTINO_AVISO: Record<TipoAviso, { texto: string; ruta: string }> = {
  ot_asignada: { texto: 'Mi ruta', ruta: '/flito/ruta' },
  entrega_programada: { texto: 'Mi ruta', ruta: '/flito/ruta' },
  ot_cerrada: { texto: 'En camino', ruta: '/flito/logistica/en-camino' },
  novedad_recogida: { texto: 'Hoy', ruta: '/flito/logistica/hoy' },
  llegada_flit: { texto: 'En FLIT', ruta: '/flito/logistica/en-flit' },
  entregado: { texto: 'Entregas', ruta: '/flito/logistica/entregas' },
  alerta_sin_recoger: { texto: 'Hoy', ruta: '/flito/logistica/hoy' },
  alerta_ot_abierta: { texto: 'Hoy', ruta: '/flito/logistica/hoy' },
  alerta_en_flit: { texto: 'En FLIT', ruta: '/flito/logistica/en-flit' },
  solicitud_retirada: { texto: 'Cola de SOAT', ruta: '/flito/soat' },
};

export const ICONO_AVISO: Record<TipoAviso, NombreIcono> = {
  ot_asignada: 'ruta',
  entrega_programada: 'ruta',
  ot_cerrada: 'doble-check',
  novedad_recogida: 'exclamacion',
  llegada_flit: 'check',
  entregado: 'firma',
  alerta_sin_recoger: 'alerta',
  alerta_ot_abierta: 'alerta',
  alerta_en_flit: 'alerta',
  solicitud_retirada: 'devolucion',
};

/**
 * Copy de la campana y de la bitácora (§9 de la spec): una frase de qué pasó (título) y una de qué sigue (cuerpo).
 * Sin datos del titular: cantidad, alias del organismo y nombre de la compañía (la campana es una superficie con
 * sesión). Cada parte opcional se cae sola si el aviso no la trae.
 */
export function copyAviso(a: Pick<AvisoMock, 'tipo' | 'organismoNombre' | 'companiaNombre' | 'cantidad'>): { titulo: string; cuerpo: string } {
  const n = a.cantidad;
  const cia = a.companiaNombre ? `${a.companiaNombre}: ` : '';
  switch (a.tipo) {
    case 'ot_asignada':
      return {
        titulo: a.organismoNombre ? `Nueva parada: ${a.organismoNombre}` : 'Tiene una parada nueva',
        cuerpo: n ? `Recoja ${docs(n)}. Ábrala en «Mi ruta».` : 'Ábrala en «Mi ruta».',
      };
    case 'entrega_programada':
      return {
        titulo: 'Entrega por recoger en FLIT',
        cuerpo: `${cia}${n ? `${docs(n)}. ` : ''}${n === 1 ? 'Recójalo' : 'Recójalos'} en FLIT; la entrega está en «Mi ruta».`,
      };
    case 'ot_cerrada':
      return {
        titulo: a.organismoNombre ? `Se cerró la OT de ${a.organismoNombre}` : 'Se cerró una OT',
        cuerpo: `${n != null ? `Se ${n === 1 ? 'recogió' : 'recogieron'} ${docs(n)}. ` : ''}Lo que va a FLIT aparece en «En camino».`,
      };
    case 'novedad_recogida':
      return {
        titulo: a.organismoNombre ? `Novedad en la ruta: ${a.organismoNombre}` : 'Novedad en la ruta',
        cuerpo: n && n > 1 ? `El mensajero reportó ${n} novedades. Resuélvalas en «Hoy».` : 'El mensajero reportó una novedad. Resuélvala en «Hoy».',
      };
    case 'llegada_flit':
      return {
        titulo: n ? `${n === 1 ? 'Llegó 1 documento' : `Llegaron ${n} documentos`} a FLIT` : 'Llegaron documentos a FLIT',
        cuerpo: `${a.organismoNombre ? `Vienen de ${a.organismoNombre}. ` : ''}Ya están en «En FLIT», listos para programar su entrega.`,
      };
    case 'entregado':
      return {
        titulo: a.companiaNombre ? `Entrega firmada: ${a.companiaNombre}` : 'Entrega firmada',
        cuerpo: `${n ? `Se ${n === 1 ? 'entregó' : 'entregaron'} ${docs(n)}. ` : ''}El acta firmada queda en «Entregas», en «Cerradas».`,
      };
    case 'alerta_sin_recoger':
      return {
        titulo: `${cia}${n ? `${docs(n)} ${tiene(n)}` : 'Hay documentos con'} alerta por días sin recoger`,
        cuerpo: 'Véalos en «Hoy» con el filtro «Con alerta».',
      };
    case 'alerta_ot_abierta':
      return {
        titulo: n === 1 ? '1 OT de un día anterior sigue abierta' : `${n ?? 'Varias'} OT de días anteriores siguen abiertas`,
        cuerpo: n === 1 ? 'Revísela en «Hoy» y hable con el mensajero.' : 'Revíselas en «Hoy» y hable con los mensajeros.',
      };
    case 'alerta_en_flit':
      return {
        titulo: `${cia}${n ? `${docs(n)} ${tiene(n)}` : 'Hay documentos con'} alerta por días en FLIT`,
        cuerpo: 'Programe su entrega en «En FLIT».',
      };
    case 'solicitud_retirada':
      return {
        titulo: 'Se retiró 1 SOAT que usted solicitó',
        cuerpo: 'Su trámite se anuló en FLIT y salió de la cola. No tiene que hacer nada más.',
      };
  }
}

/** Texto de la notificación del celular (sw.js). Solo `ot_asignada` y `entrega_programada` llevan push (RN-AL3). */
export function copyPush(tipo: 'ot_asignada' | 'entrega_programada', cantidad: number | null, nombre: string | null) {
  if (tipo === 'ot_asignada') {
    return {
      titulo: 'Nueva parada en su ruta',
      cuerpo: cantidad ? `${nombre ? `${nombre}: ` : 'Tiene '}${docs(cantidad)} por recoger.` : 'Ábrala en Mi ruta.',
    };
  }
  return {
    titulo: 'Nueva entrega en su ruta',
    cuerpo: cantidad ? `Recoja ${docs(cantidad)} en FLIT para entregar.` : 'Recoja los documentos en FLIT. Ábrala en Mi ruta.',
  };
}

const OPERACIONES: AvisoMock[] = [
  { id: 'a1', tipo: 'ot_cerrada', organismoNombre: ORG_LOMA, companiaNombre: null, cantidad: 7, cuando: 'hace 5 min', dia: 'Hoy', visto: false },
  { id: 'a2', tipo: 'novedad_recogida', organismoNombre: ORG_PUERTO, companiaNombre: null, cantidad: 1, cuando: 'hace 40 min', dia: 'Hoy', visto: false },
  { id: 'a3', tipo: 'alerta_sin_recoger', organismoNombre: null, companiaNombre: null, cantidad: 3, cuando: '7:00 a. m.', dia: 'Hoy', visto: false },
  { id: 'a4', tipo: 'alerta_en_flit', organismoNombre: null, companiaNombre: null, cantidad: 5, cuando: '7:00 a. m.', dia: 'Hoy', visto: false },
  { id: 'a5', tipo: 'llegada_flit', organismoNombre: ORG_SANTA, companiaNombre: null, cantidad: 4, cuando: 'ayer, 4:10 p. m.', dia: 'Ayer', visto: false },
  { id: 'a6', tipo: 'entregado', organismoNombre: null, companiaNombre: CIA_SUR, cantidad: 2, cuando: 'ayer, 2:35 p. m.', dia: 'Ayer', visto: true },
  { id: 'a7', tipo: 'alerta_ot_abierta', organismoNombre: null, companiaNombre: null, cantidad: 1, cuando: 'ayer, 7:00 a. m.', dia: 'Ayer', visto: true },
  { id: 'a8', tipo: 'ot_cerrada', organismoNombre: ORG_SANTA, companiaNombre: null, cantidad: 4, cuando: 'jue. 10 dic., 11:20 a. m.', dia: 'jueves 10 de diciembre', visto: true },
  { id: 'a9', tipo: 'llegada_flit', organismoNombre: null, companiaNombre: CIA_CENTRO, cantidad: 2, cuando: 'jue. 10 dic., 10:05 a. m.', dia: 'jueves 10 de diciembre', visto: true },
  { id: 'a10', tipo: 'solicitud_retirada', organismoNombre: null, companiaNombre: null, cantidad: null, cuando: 'mié. 9 dic., 5:30 p. m.', dia: 'miércoles 9 de diciembre', visto: true },
];

const COORDINADOR: AvisoMock[] = [
  { id: 'c1', tipo: 'ot_cerrada', organismoNombre: ORG_LOMA, companiaNombre: null, cantidad: 7, cuando: 'hace 5 min', dia: 'Hoy', visto: false },
  { id: 'c2', tipo: 'llegada_flit', organismoNombre: ORG_SANTA, companiaNombre: null, cantidad: 4, cuando: 'ayer, 4:10 p. m.', dia: 'Ayer', visto: false },
  { id: 'c3', tipo: 'alerta_sin_recoger', organismoNombre: null, companiaNombre: null, cantidad: 2, cuando: '7:00 a. m.', dia: 'Hoy', visto: true },
];

const MENSAJERO: AvisoMock[] = [
  { id: 'm1', tipo: 'ot_asignada', organismoNombre: ORG_LOMA, companiaNombre: null, cantidad: 6, cuando: 'hace 2 min', dia: 'Hoy', visto: false },
  { id: 'm2', tipo: 'entrega_programada', organismoNombre: null, companiaNombre: CIA_NORTE, cantidad: 3, cuando: 'hace 1 h', dia: 'Hoy', visto: false },
  { id: 'm3', tipo: 'ot_asignada', organismoNombre: ORG_SANTA, companiaNombre: null, cantidad: 2, cuando: 'ayer, 9:10 a. m.', dia: 'Ayer', visto: true },
];

export const AVISOS: AvisoMock[] = ES_MENSAJERO ? MENSAJERO : ES_COORDINADOR ? COORDINADOR : OPERACIONES;

// ── Historial por placa ─────────────────────────────────────────────────────────────────────────────
export type ChipTono = 'success' | 'active' | 'warning' | 'danger' | 'draft' | 'neutral';
export interface DocHistorial { tipo: 'Licencia de tránsito' | 'Placa'; destino: string; donde: string; tono: ChipTono; estado: string }
export interface ActaHistorial { numero: string; punto: string; estado: string; tono: ChipTono; fecha: string }
export interface ViajeHistorial { tramo: string; medio: string; guia: string | null; fecha: string; estado: string; tono: ChipTono }
export interface HitoHistorial { fecha: string; titulo: string; docs: 'Licencia' | 'Placa' | 'Licencia y placa'; detalle?: string; alerta?: boolean }
export interface TramiteHistorial {
  id: string; tipo: string; numero: string; compania: string; proveedor: string; aprobado: string;
  estado: string; tono: ChipTono; docs: DocHistorial[]; actas: ActaHistorial[]; viajes: ViajeHistorial[]; hitos: HitoHistorial[];
}

export const PLACA_BUSCADA = 'ZZA101';

export const HISTORIAL: TramiteHistorial[] = [
  {
    id: 't1', tipo: 'Traspaso', numero: '50112', compania: CIA_NORTE, proveedor: PROV_NORTE, aprobado: '9 dic. 2026',
    estado: 'En FLIT', tono: 'active',
    docs: [
      { tipo: 'Licencia de tránsito', destino: 'Pasa por FLIT y va al cliente', donde: 'En FLIT desde el 10 dic.', estado: 'Día 2', tono: 'warning' },
      { tipo: 'Placa', destino: 'Lo gestiona el cliente', donde: 'No la recoge FLITO', estado: 'Lo gestiona el cliente', tono: 'neutral' },
    ],
    actas: [
      { numero: 'Acta 1029', punto: 'Organismo · Tránsito de Loma Verde', estado: 'Firmada', tono: 'success', fecha: '10 dic., 9:50 a. m.' },
      { numero: 'Acta 1030', punto: 'Llegada a FLIT', estado: 'Recibida', tono: 'success', fecha: '10 dic., 11:30 a. m.' },
    ],
    viajes: [
      { tramo: 'Tránsito de Loma Verde → FLIT', medio: `Mensajero · ${MENSAJERO_1}`, guia: null, fecha: '10 dic.', estado: 'Entregado en FLIT', tono: 'success' },
    ],
    hitos: [
      { fecha: '10 dic., 11:30 a. m.', titulo: 'Recibido en FLIT', docs: 'Licencia', detalle: `Lo confirmó ${OPERADORA} con su sesión.` },
      { fecha: '10 dic., 10:05 a. m.', titulo: `En camino a FLIT con ${MENSAJERO_1}`, docs: 'Licencia', detalle: `Lote de ${CIA_NORTE}: va a FLIT (ruta por FLIT).` },
      { fecha: '10 dic., 9:50 a. m.', titulo: `Recogida en ${ORG_LOMA}`, docs: 'Licencia', detalle: 'OT de la recogida 1. Escaneada.' },
      { fecha: '10 dic., 9:10 a. m.', titulo: `En la recogida 1 (9:10 a. m.) con ${MENSAJERO_1}`, docs: 'Licencia', detalle: PROV_NORTE },
      { fecha: '9 dic., 3:20 p. m.', titulo: 'Lo gestiona el cliente', docs: 'Placa', detalle: `Motivo: «El cliente la reclama en el organismo». Lo marcó ${OPERADORA}.` },
      { fecha: '9 dic., 2:00 p. m.', titulo: 'Entró a la logística', docs: 'Licencia y placa', detalle: 'Trámite aprobado.' },
    ],
  },
  {
    id: 't2', tipo: 'Levantamiento de prenda', numero: '48201', compania: CIA_NORTE, proveedor: PROV_NORTE, aprobado: '1 dic. 2026',
    estado: 'Entregado', tono: 'success',
    docs: [
      { tipo: 'Licencia de tránsito', destino: 'Llegó por correo a FLIT y salió por paquetería', donde: 'Entregada el 5 dic.', estado: 'Entregada', tono: 'success' },
    ],
    actas: [
      { numero: 'Acta 0987', punto: 'Llegada a FLIT · por correo', estado: 'Recibida', tono: 'success', fecha: '3 dic., 11:15 a. m.' },
      { numero: 'Acta 0991', punto: `Cliente · ${CIA_NORTE}`, estado: 'Entregada', tono: 'success', fecha: '5 dic., 4:40 p. m.' },
    ],
    viajes: [
      { tramo: 'Tránsito de Puerto Arena → FLIT', medio: `Correo · ${PAQUETERIA}`, guia: '9990001187', fecha: '3 dic.', estado: 'Entregado en FLIT', tono: 'success' },
      { tramo: `FLIT → ${CIA_NORTE}`, medio: `Paquetería · ${PAQUETERIA}`, guia: '9990001234', fecha: '4 dic.', estado: 'Entregado', tono: 'success' },
    ],
    hitos: [
      { fecha: '5 dic., 4:40 p. m.', titulo: `Entregado a ${CIA_NORTE}`, docs: 'Licencia', detalle: `La transportadora entregó. Lo confirmó ${OPERADORA} con su sesión.` },
      { fecha: '4 dic., 9:00 a. m.', titulo: 'Salió de FLIT por paquetería', docs: 'Licencia', detalle: `${PAQUETERIA} · guía 9990001234. Queda en tránsito hasta confirmar la entrega.` },
      { fecha: '3 dic., 11:15 a. m.', titulo: 'Recibido en FLIT por correo', docs: 'Licencia', detalle: `Llegó en el envío de ${PAQUETERIA} (guía 9990001187). Lo confirmó ${OPERADORA}.` },
      { fecha: '2 dic., 8:30 a. m.', titulo: 'Llega por correo a FLIT', docs: 'Licencia', detalle: `${ORG_PUERTO} está fuera de ruta.` },
      { fecha: '1 dic., 4:15 p. m.', titulo: 'Entró a la logística', docs: 'Licencia', detalle: 'Trámite aprobado. Este tipo de trámite no incluye placa.' },
    ],
  },
  {
    id: 't3', tipo: 'Matrícula inicial', numero: '39877', compania: CIA_SUR, proveedor: PROV_SUR, aprobado: '20 nov. 2026',
    estado: 'Cierre histórico', tono: 'draft',
    docs: [
      { tipo: 'Licencia de tránsito', destino: '—', donde: 'Salió de los pendientes en la depuración inicial', estado: 'Cierre histórico', tono: 'draft' },
    ],
    actas: [],
    viajes: [],
    hitos: [
      { fecha: '27 nov., 12:00 a. m.', titulo: 'Cierre histórico', docs: 'Licencia', detalle: 'Salió de los pendientes en la depuración inicial de la logística: el trámite se aprobó antes del 27 nov. 2026 y no tiene recorrido en FLITO.' },
      { fecha: '20 nov., 10:40 a. m.', titulo: 'Entró a la logística', docs: 'Licencia', detalle: 'Trámite aprobado.' },
    ],
  },
];
