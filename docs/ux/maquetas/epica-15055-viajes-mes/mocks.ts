// Datos 100 % SINTÉTICOS de la maqueta de B3 (Épica #15055, ADR-0065). DESCARTABLE. Personas, compañías y proveedores de
// `apps/web/e2e/helpers/datos-demo.ts`; placas de la serie ZZ; transportadoras inventadas. Nada sale de una base real.
//
// Vistas (?vista=…), todas con &tema=oscuro:
//   PR 1  modal · modal-aviso · modal-validacion · modal-sin-tarifa · modal-conexion · modal-cargando · modal-error-carga ·
//         lista · lista-quitar · lista-liquidado · lista-facturado · lista-vacia ·
//         masivo · masivo-tercero · masivo-resultado · motivos · motivos-editar · motivos-validacion
//   PR 2  muro · muro-menu · muro-bloqueado · mes · mes-vacio · mes-cargando · mes-error (mes… también con &rol=financiera)
const q = new URLSearchParams(location.search);
export const VISTA = q.get('vista') ?? 'muro';
export const FINANCIERA = q.get('rol') === 'financiera';
export const es = (prefijo: string) => VISTA === prefijo || VISTA.startsWith(`${prefijo}-`);

export const RUTA = '/flito/logistica';
export const rutaInicial = () => {
  if (FINANCIERA || es('mes')) return `${RUTA}/cuenta/mes`;
  if (es('masivo')) return `${RUTA}/configuracion/viajes-adicionales`;
  if (es('motivos')) return `${RUTA}/configuracion/motivos`;
  if (es('lista') || es('modal')) return `${RUTA}/historial`;
  return `${RUTA}/cuenta`;
};

export const NORTE = 'Concesionario Demo Norte';
export const SUR = 'Concesionario Demo Sur';
export const CENTRO = 'Concesionario Demo Centro';
export const PROV_NORTE = 'Transportes Demo Norte';
export const PROV_SUR = 'Mensajería Demo Sur';
export const PROVEEDORES = [PROV_NORTE, PROV_SUR];
/** El envío YA cobrado del trámite: no es el tercero de un viaje extra. */
export const PAQUETERIA = 'Paquetería Demo';
/** La transportadora de un viaje extra. */
export const TERCERO = 'Envíos Demo Centro';
export const TARIFA = 45_000;

export const TRAMITE = { placa: 'ZZA101', idFlit: 'F-20101', tipo: 'Traspaso', compania: NORTE, proveedorSugerido: PROV_NORTE };

// ── Catálogo ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface Motivo {
  id: string; nombre: string; llegada: boolean; adicional: boolean; exigeDetalle?: boolean; activo: boolean; sistema?: boolean;
}
export const MOTIVOS: Motivo[] = [
  { id: 'm1', nombre: 'Verificación de documentos', llegada: true, adicional: false, activo: true },
  { id: 'm2', nombre: 'Consolidar con otros trámites', llegada: true, adicional: false, activo: true },
  { id: 'm3', nombre: 'Dirección errada', llegada: true, adicional: true, activo: true },
  { id: 'm4', nombre: 'Devolución', llegada: false, adicional: true, activo: true },
  { id: 'm5', nombre: 'Segunda entrega', llegada: false, adicional: true, activo: true },
  { id: 'm6', nombre: 'Documento faltante', llegada: false, adicional: true, activo: true },
  { id: 'm7', nombre: 'Otro', llegada: true, adicional: true, exigeDetalle: true, activo: true },
  { id: 'm8', nombre: 'Cierre de oficina', llegada: true, adicional: false, activo: false },
  { id: 's1', nombre: 'Ruta por FLIT', llegada: true, adicional: false, activo: true, sistema: true },
];
export const MOTIVOS_VIAJE = MOTIVOS.filter((m) => m.adicional && m.activo && !m.sistema);

// ── Viajes del trámite F-20101 ───────────────────────────────────────────────────────────────────────────────────────
export interface Viaje {
  id: string; numero: number; valor: number; motivo: string; detalle?: string; quien: string | null; tercero?: boolean;
  fijacion: string; por: string; fecha: string;
}
export const VIAJES: Viaje[] = [
  { id: 'v2', numero: 2, valor: 40_000, motivo: 'Devolución', quien: null, fijacion: 'Valor escrito · la tarifa era $ 45.000', por: 'Laura Demo', fecha: '20 nov 2026' },
  { id: 'v3', numero: 3, valor: 52_000, motivo: 'Otro', detalle: 'La sede estaba cerrada y se volvió al día siguiente', quien: TERCERO, tercero: true, fijacion: 'Valor escrito · la tarifa era $ 45.000', por: 'Laura Demo', fecha: '9 dic 2026' },
  { id: 'v4', numero: 4, valor: 45_000, motivo: 'Segunda entrega', quien: PROV_NORTE, fijacion: 'Tarifa de la compañía', por: 'Laura Demo', fecha: '14 dic 2026' },
];

// ── Muro ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface FilaMuro {
  id: string; placa: string; tipo: string; idFlit: string; estado: string; compania: string; prendida: boolean;
  cuenta: { entra: true; agregada?: string } | { entra: false; motivo: string };
  /** null: FLITO no gestiona su logística. */
  viajes: { cantidad: number; total: number; ultimo: { motivo: string; valor: number; quien: string | null } | null } | null;
  bloqueo: 'liquidado' | 'facturado' | 'no_entra' | null;
}
export const FILAS_MURO: FilaMuro[] = [
  { id: 't1', placa: 'ZZA101', tipo: 'Traspaso', idFlit: 'F-20101', estado: 'Aprobado', compania: NORTE, prendida: true, cuenta: { entra: true }, viajes: { cantidad: 3, total: 137_000, ultimo: { motivo: 'Segunda entrega', valor: 45_000, quien: PROV_NORTE } }, bloqueo: null },
  { id: 't2', placa: 'ZZF808', tipo: 'Radicación de cuenta', idFlit: 'F-20181', estado: 'Entregado', compania: NORTE, prendida: true, cuenta: { entra: true }, viajes: { cantidad: 0, total: 0, ultimo: null }, bloqueo: null },
  { id: 't3', placa: 'ZZD505', tipo: 'Cambio de color', idFlit: 'F-20152', estado: 'Entregado', compania: SUR, prendida: false, cuenta: { entra: true, agregada: 'Agregada por Laura Demo el 12 dic.' }, viajes: { cantidad: 1, total: 28_000, ultimo: { motivo: 'Segunda entrega', valor: 28_000, quien: TERCERO } }, bloqueo: null },
  { id: 't4', placa: 'ZZB202', tipo: 'Matrícula inicial', idFlit: 'F-20108', estado: 'Aprobado', compania: NORTE, prendida: true, cuenta: { entra: true }, viajes: { cantidad: 1, total: 45_000, ultimo: { motivo: 'Devolución', valor: 45_000, quien: PROV_NORTE } }, bloqueo: 'liquidado' },
  { id: 't5', placa: 'ZZC303', tipo: 'Traspaso', idFlit: 'F-20115', estado: 'Aprobado', compania: CENTRO, prendida: true, cuenta: { entra: true }, viajes: { cantidad: 0, total: 0, ultimo: null }, bloqueo: 'facturado' },
  { id: 't6', placa: 'ZZE707', tipo: 'Traspaso', idFlit: 'F-20170', estado: 'Aprobado', compania: CENTRO, prendida: true, cuenta: { entra: false, motivo: 'Aprobado antes de habilitar la logística' }, viajes: null, bloqueo: 'no_entra' },
  { id: 't7', placa: 'ZZG909', tipo: 'Traspaso', idFlit: 'F-20190', estado: 'Entregado', compania: SUR, prendida: false, cuenta: { entra: false, motivo: 'Logística apagada' }, viajes: null, bloqueo: 'no_entra' },
];

// ── Mes ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface LineaMes {
  id: string; placa: string; idFlit: string; compania: string; motivo: string; detalle?: string; transportadora?: string;
  fecha: string; valor: number; noSeCobra?: string;
}
export const LINEAS_PROVEEDOR: LineaMes[] = [
  { id: 'l1', placa: 'ZZA101', idFlit: 'F-20101', compania: NORTE, motivo: 'Segunda entrega', fecha: '14 dic', valor: 45_000 },
  { id: 'l2', placa: 'ZZB202', idFlit: 'F-20108', compania: NORTE, motivo: 'Devolución', fecha: '12 dic', valor: 45_000 },
  { id: 'l3', placa: 'ZZD404', idFlit: 'F-20120', compania: SUR, motivo: 'Segunda entrega', fecha: '10 dic', valor: 45_000, noSeCobra: 'El cliente gestiona la logística' },
  { id: 'l4', placa: 'ZZH313', idFlit: 'F-20131', compania: CENTRO, motivo: 'Otro', detalle: 'La compañía cambió de sede', fecha: '5 dic', valor: 60_000 },
  { id: 'l5', placa: 'ZZC104', idFlit: 'F-20140', compania: CENTRO, motivo: 'Documento faltante', fecha: '3 dic', valor: 45_000, noSeCobra: 'El trámite se anuló' },
];
export const LINEAS_TERCEROS: LineaMes[] = [
  { id: 'x1', placa: 'ZZD505', idFlit: 'F-20152', compania: SUR, motivo: 'Segunda entrega', transportadora: TERCERO, fecha: '13 dic', valor: 28_000 },
  { id: 'x2', placa: 'ZZA101', idFlit: 'F-20101', compania: NORTE, motivo: 'Otro', detalle: 'La sede estaba cerrada y se volvió al día siguiente', transportadora: TERCERO, fecha: '9 dic', valor: 52_000 },
];
export const totalDe = (l: LineaMes[]) => l.reduce((s, x) => s + (x.noSeCobra ? 0 : x.valor), 0);
