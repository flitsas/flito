// Datos 100 % SINTÉTICOS de la maqueta «En camino y En FLIT» (Épica #15021, pieza B3U). DESCARTABLE.
// Placas de la serie ZZ; organismos, compañías, proveedores, transportadoras y personas inventados (los mismos nombres
// de las maquetas de los bloques 1 y 2). Nada sale de una base real.
//
// Vistas (?vista=…; &rol=proveedor para el coordinador del proveedor; &tema=oscuro):
//   En camino:  en-camino · en-camino-cargando · en-camino-error · en-camino-vacio · en-camino-no-llego ·
//               en-camino-excepcion · en-camino-recibido · correo-seleccion · correo · correo-validacion · correo-error-ot
//   En FLIT:    en-flit · en-flit-seleccion · en-flit-cargando · en-flit-error · en-flit-vacio · programar ·
//               programar-sin-direccion · programar-error-docs · programar-error-mensajero · salida-paqueteria ·
//               salida-validacion · salida-tercero
//   Deltas:     despachar · actas · motivos · tarifas · tarifas-lleno · finanzas · finanzas-externo · finanzas-correo-tercero ·
//               finanzas-sin-vigencia · fila-viaje
//   Mensajero:  ruta-entregas · ruta-paso-entrega · ruta-paso-entrega-error
// La tabla completa (qué muestra cada vista y su captura) está en docs/ux/logistica-tramos-en-flit-15021.md §13.

const q = new URLSearchParams(location.search);
export const VISTA = q.get('vista') ?? 'en-camino';
export type Rol = 'operaciones' | 'proveedor' | 'mensajero';
export const ROL: Rol = VISTA.startsWith('ruta') ? 'mensajero' : q.get('rol') === 'proveedor' ? 'proveedor' : 'operaciones';
export const ES_PROVEEDOR = ROL === 'proveedor';
/** El proveedor del coordinador y de la mensajera de la maqueta. */
export const PROVEEDOR_SESION = 'andina';

export const FECHA = 'lunes 14 de diciembre';
export const OPERADOR = 'Operador Demo';
/** `flito_logistica_recogida_parametros.dias_alerta_en_flit` (por defecto 3). */
export const UMBRAL_FLIT = 3;

export const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-CO')} ${n === 1 ? uno : varios}`;
export function lista(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? '';
  return `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}
export const pesos = (n: number) => `$ ${n.toLocaleString('es-CO')}`;
/** «ZZA123» → «ZZA 123» (mismo formato que `formatoPlaca` del kit, sin importarlo aquí). */
export const placaTexto = (p: string) => p.replace(/^([A-Z]{3})(\d)/, '$1 $2');

// ─────────── Catálogos ───────────

export interface Proveedor { id: string; nombre: string }
export const PROVEEDORES: Proveedor[] = [
  { id: 'andina', nombre: 'Logística Andina' },
  { id: 'valle', nombre: 'Mensajería del Valle' },
  { id: 'norte', nombre: 'Envíos del Norte' },
];
export const nombreProveedor = (id: string | null) => PROVEEDORES.find((p) => p.id === id)?.nombre ?? 'Sin proveedor';

export interface Compania {
  id: string; nombre: string; proveedor: string | null;
  /** `clients.direccion` (hasta el bloque 4 no hay libreta). Puede faltar. */
  direccion: string | null; municipio: string | null;
  /** Tarifa vigente `logistica_flit_cliente` (dato que hoy NO trae el contrato: pregunta D3 de la spec). */
  tarifaFlitCliente: number | null;
}
export const COMPANIAS: Compania[] = [
  { id: 'leasing', nombre: 'Leasing Prueba S.A.', proveedor: 'andina', direccion: 'Calle 10 # 43-20, oficina 501', municipio: 'Loma Verde', tarifaFlitCliente: 14000 },
  { id: 'renting', nombre: 'Renting Ejemplo S.A.S.', proveedor: 'andina', direccion: 'Carrera 7 # 71-21', municipio: 'Puerto Arena', tarifaFlitCliente: null },
  { id: 'concesionario', nombre: 'Concesionario Muestra S.A.', proveedor: 'valle', direccion: null, municipio: null, tarifaFlitCliente: 12500 },
  { id: 'flota', nombre: 'Flota Demo S.A.S.', proveedor: 'valle', direccion: 'Avenida 3 Norte # 25-40', municipio: 'Valle Claro', tarifaFlitCliente: 13000 },
  { id: 'transportes', nombre: 'Transportes Ejemplo S.A.S.', proveedor: 'norte', direccion: 'Diagonal 45 # 12-08', municipio: 'Santa Brisa', tarifaFlitCliente: 15000 },
  { id: 'comercial', nombre: 'Comercial Ficticia S.A.S.', proveedor: null, direccion: null, municipio: null, tarifaFlitCliente: null },
];
export const compania = (id: string): Compania => COMPANIAS.find((c) => c.id === id) ?? COMPANIAS[0];

export interface Mensajero { id: string; nombre: string; proveedor: string | null }
/** `proveedor: null` = mensajero de FLITO (puede llevar entregas desde FLIT: R13; no recoge OT: D1-FLITO). */
export const MENSAJEROS: Mensajero[] = [
  { id: 'ana', nombre: 'Ana Prueba', proveedor: 'andina' },
  { id: 'bruno', nombre: 'Bruno Ejemplo', proveedor: 'andina' },
  { id: 'carla', nombre: 'Carla Muestra', proveedor: 'valle' },
  { id: 'elena', nombre: 'Elena Ficticia', proveedor: 'norte' },
  { id: 'diego', nombre: 'Diego Interno', proveedor: null },
  { id: 'sofia', nombre: 'Sofía Interna', proveedor: null },
];
export const mensajero = (id: string): Mensajero => MENSAJEROS.find((m) => m.id === id) ?? MENSAJEROS[0];

export const ORGANISMOS = {
  loma: 'Tránsito de Loma Verde',
  puerto: 'Tránsito de Puerto Arena',
  valle: 'Tránsito de Valle Claro',
  santa: 'Tránsito de Santa Brisa',
} as const;
export type OrganismoId = keyof typeof ORGANISMOS;

export type TipoDoc = 'licencia' | 'placa';
export const nombreDoc = (t: TipoDoc) => (t === 'licencia' ? 'Licencia de tránsito' : 'Placa');

export interface Doc {
  id: string; placa: string; tipo: TipoDoc; tramite: string; tipoTramite: string; compania: string; organismo: OrganismoId;
}
const doc = (placa: string, tramite: string, tipoTramite: string, cia: string, organismo: OrganismoId, tipo: TipoDoc = 'licencia'): Doc =>
  ({ id: `${placa}-${tipo}`, placa, tipo, tramite, tipoTramite, compania: cia, organismo });
/** «Licencia de tránsito ZZA 123»: nombre accesible de un documento. */
export const etiquetaDoc = (d: Doc) => `${nombreDoc(d.tipo)} ${placaTexto(d.placa)}`;

// ─────────── «En camino»: tramos `en_ruta` hacia FLIT, por mensajero ───────────

export interface DocEnCamino extends Doc { tramo: string; cerroA: string }
export interface GrupoEnCamino { mensajero: string; docs: DocEnCamino[] }
const enCamino = (tramo: string, cerroA: string, d: Doc): DocEnCamino => ({ ...d, tramo, cerroA });

export const GRUPOS_EN_CAMINO: GrupoEnCamino[] = [
  {
    mensajero: 'ana',
    docs: [
      enCamino('t1', '9:20 a. m.', doc('ZZA123', '48201', 'Traspaso', 'leasing', 'loma')),
      enCamino('t1', '9:20 a. m.', doc('ZZA126', '48252', 'Duplicado de licencia', 'leasing', 'loma')),
      enCamino('t1', '9:20 a. m.', doc('ZZC305', '48229', 'Traspaso', 'leasing', 'loma')),
      enCamino('t2', '10:05 a. m.', doc('ZZB215', '48233', 'Traspaso', 'leasing', 'puerto')),
      enCamino('t2', '10:05 a. m.', doc('ZZB221', '48241', 'Inscripción de prenda', 'leasing', 'puerto')),
      enCamino('t2', '10:05 a. m.', doc('ZZB228', '48246', 'Traspaso', 'leasing', 'puerto')),
      enCamino('t2', '10:05 a. m.', doc('ZZB233', '48255', 'Matrícula inicial', 'leasing', 'puerto')),
    ],
  },
  {
    mensajero: 'carla',
    docs: [
      enCamino('t3', '10:40 a. m.', doc('ZZD415', '48245', 'Matrícula inicial', 'concesionario', 'santa')),
      enCamino('t3', '10:40 a. m.', doc('ZZD419', '48248', 'Matrícula inicial', 'concesionario', 'santa')),
      enCamino('t4', '10:40 a. m.', doc('ZZD402', '48222', 'Traspaso', 'flota', 'santa')),
      enCamino('t4', '10:40 a. m.', doc('ZZD407', '48237', 'Traspaso', 'flota', 'santa')),
    ],
  },
  {
    mensajero: 'elena',
    docs: [enCamino('t5', '11:50 a. m.', doc('ZZF601', '48232', 'Traspaso', 'transportes', 'loma'))],
  },
];

/** Lo que se espera por correo (situación `por_correo`): exclusión viva u organismo fuera de ruta. */
export interface DocCorreo extends Doc { porque: string; detalle: string }
export const CORREO: DocCorreo[] = [
  { ...doc('ZZA101', '48213', 'Traspaso', 'renting', 'valle'), porque: 'Organismo fuera de ruta', detalle: 'Se espera desde el 9 dic.' },
  { ...doc('ZZA104', '48220', 'Levantamiento de prenda', 'renting', 'valle'), porque: 'Organismo fuera de ruta', detalle: 'Se espera desde el 10 dic.' },
  { ...doc('ZZC320', '48243', 'Duplicado de licencia', 'flota', 'loma'), porque: '«El organismo lo envía por correo certificado»', detalle: 'Operador Demo · 11 dic.' },
  { ...doc('ZZE510', '48260', 'Traspaso', 'comercial', 'santa'), porque: '«Lo envían por correo a FLIT»', detalle: 'Operador Demo · 12 dic.' },
];
export const recibible = (d: Doc) => compania(d.compania).proveedor !== null;

// ─────────── «En FLIT»: documentos `en_flit`, por compañía ───────────

export interface DocEnFlit extends Doc { llego: string; llegoComo: string; dias: number }
const enFlit = (d: Doc, llego: string, llegoComo: string, dias: number): DocEnFlit => ({ ...d, llego, llegoComo, dias });

export const EN_FLIT: DocEnFlit[] = [
  enFlit(doc('ZZA107', '48231', 'Traspaso', 'leasing', 'loma'), '9 dic. · con Ana Prueba', 'desde Tránsito de Loma Verde', 4),
  enFlit(doc('ZZA112', '48235', 'Traspaso', 'leasing', 'loma'), '9 dic. · con Ana Prueba', 'desde Tránsito de Loma Verde', 4),
  enFlit(doc('ZZC318', '48238', 'Traspaso', 'leasing', 'loma'), '10 dic. · con Bruno Ejemplo', 'desde Tránsito de Loma Verde', 3),
  enFlit(doc('ZZC311', '48234', 'Matrícula inicial', 'leasing', 'loma'), '11 dic. · con Ana Prueba', 'desde Tránsito de Loma Verde', 2),
  enFlit(doc('ZZC314', '48236', 'Cambio de color', 'leasing', 'valle'), 'Hoy · por correo', 'Mensajería Exprés Demo', 1),
  enFlit(doc('ZZB204', '48190', 'Traspaso', 'renting', 'valle'), '9 dic. · por correo', 'Correo Ejemplo S.A.S.', 4),
  enFlit(doc('ZZB207', '48195', 'Levantamiento de prenda', 'renting', 'valle'), '9 dic. · por correo', 'Correo Ejemplo S.A.S.', 4),
  enFlit(doc('ZZB210', '48226', 'Traspaso', 'renting', 'puerto'), '11 dic. · con Bruno Ejemplo', 'desde Tránsito de Puerto Arena', 2),
  enFlit(doc('ZZD424', '48253', 'Matrícula inicial', 'concesionario', 'santa'), '11 dic. · con Carla Muestra', 'desde Tránsito de Santa Brisa', 2),
  enFlit(doc('ZZD430', '48263', 'Matrícula inicial', 'concesionario', 'santa'), 'Hoy · con Carla Muestra', 'desde Tránsito de Santa Brisa', 1),
  enFlit(doc('ZZF604', '48256', 'Matrícula inicial', 'transportes', 'loma'), '11 dic. · con Elena Ficticia', 'desde Tránsito de Loma Verde', 2),
  enFlit(doc('ZZF604', '48256', 'Matrícula inicial', 'transportes', 'loma', 'placa'), '11 dic. · con Elena Ficticia', 'desde Tránsito de Loma Verde', 2),
  enFlit(doc('ZZD411', '48239', 'Cambio de color', 'flota', 'santa'), 'Hoy · con Carla Muestra', 'desde Tránsito de Santa Brisa', 1),
];

// ─────────── Finanzas: líneas de los tramos de un trámite ───────────

export type Medio = 'mensajero' | 'correo_externo' | 'paqueteria' | 'tercero';
export type Concepto = 'logistica_flit' | 'logistica_flit_cliente' | 'costo_externo' | 'incluido' | 'sin_cobro' | 'sin_tarifa';
export interface LineaTramo {
  id: string; tramo: string; documento: TipoDoc; origen: 'organismo' | 'flit'; destino: 'flit' | 'cliente';
  medio: Medio; concepto: Concepto; precio: number | null; fecha: string; transportadora?: string; guia?: string;
}
export interface TramiteFinanzas { idFlit: string; placa: string; compania: string; lineas: LineaTramo[]; total: number }

export const TRAMITES_FINANZAS: Record<string, TramiteFinanzas> = {
  // AC5, primer caso (OT → FLIT → cliente por mensajero), con la entrega aún «sin tarifa» (Q5).
  finanzas: {
    idFlit: '48231', placa: 'ZZA107', compania: 'leasing', total: 16000,
    lineas: [
      { id: 'l1', tramo: 'a', documento: 'licencia', origen: 'organismo', destino: 'flit', medio: 'mensajero', concepto: 'logistica_flit', precio: 16000, fecha: '9 dic.' },
      { id: 'l2', tramo: 'a', documento: 'placa', origen: 'organismo', destino: 'flit', medio: 'mensajero', concepto: 'incluido', precio: 0, fecha: '9 dic.' },
      { id: 'l3', tramo: 'b', documento: 'licencia', origen: 'flit', destino: 'cliente', medio: 'mensajero', concepto: 'sin_tarifa', precio: null, fecha: '14 dic.' },
      { id: 'l4', tramo: 'b', documento: 'placa', origen: 'flit', destino: 'cliente', medio: 'mensajero', concepto: 'incluido', precio: 0, fecha: '14 dic.' },
    ],
  },
  // AC5, segundo caso (en FLIT y paquetería = tarifa FLIT + costo).
  'finanzas-externo': {
    idFlit: '48238', placa: 'ZZC318', compania: 'leasing', total: 38500,
    lineas: [
      { id: 'p1', tramo: 'a', documento: 'licencia', origen: 'organismo', destino: 'flit', medio: 'mensajero', concepto: 'logistica_flit', precio: 16000, fecha: '10 dic.' },
      { id: 'p2', tramo: 'b', documento: 'licencia', origen: 'flit', destino: 'cliente', medio: 'paqueteria', concepto: 'costo_externo', precio: 22500, fecha: '14 dic.', transportadora: 'Mensajería Exprés Demo', guia: '7781-2290' },
    ],
  },
  // Llega por correo (costo del envío) y lo recoge un tercero (sin cobro).
  'finanzas-correo-tercero': {
    idFlit: '48190', placa: 'ZZB204', compania: 'renting', total: 9500,
    lineas: [
      { id: 'c1', tramo: 'a', documento: 'licencia', origen: 'organismo', destino: 'flit', medio: 'correo_externo', concepto: 'costo_externo', precio: 9500, fecha: '9 dic.', transportadora: 'Correo Ejemplo S.A.S.', guia: '5520-118' },
      { id: 'c2', tramo: 'b', documento: 'licencia', origen: 'flit', destino: 'cliente', medio: 'tercero', concepto: 'sin_cobro', precio: 0, fecha: '14 dic.' },
    ],
  },
  // «Aplicar tarifa» sin vigencia: Renting no tiene tarifa FLIT → cliente.
  'finanzas-sin-vigencia': {
    idFlit: '48226', placa: 'ZZB210', compania: 'renting', total: 16000,
    lineas: [
      { id: 's1', tramo: 'a', documento: 'licencia', origen: 'organismo', destino: 'flit', medio: 'mensajero', concepto: 'logistica_flit', precio: 16000, fecha: '11 dic.' },
      { id: 's2', tramo: 'b', documento: 'licencia', origen: 'flit', destino: 'cliente', medio: 'mensajero', concepto: 'sin_tarifa', precio: null, fecha: '14 dic.' },
    ],
  },
};

// ─────────── Motivos de llegada ───────────

export interface Motivo { id: string; nombre: string; activo: boolean; sistema?: string }
export const MOTIVOS: Motivo[] = [
  { id: 'm-pidio', nombre: 'El cliente pidió pasar por FLIT', activo: true },
  { id: 'm-novedad', nombre: 'Documento con novedad', activo: true },
  { id: 'm-cerrada', nombre: 'Dirección de entrega cerrada', activo: true },
  { id: 'm-reprog', nombre: 'Entrega reprogramada', activo: false },
  { id: 'ruta_por_flit', nombre: 'Ruta por FLIT', activo: true, sistema: 'FLITO lo pone solo cuando una compañía va a FLIT al cerrar la OT. No se puede renombrar ni desactivar.' },
  { id: 'correo_externo', nombre: 'Llega por correo / externo', activo: true, sistema: 'FLITO lo pone solo al recibir en FLIT lo que llegó por correo. No se puede renombrar ni desactivar.' },
];

// ─────────── Mensajero: «Entregas» de «Mi ruta» ───────────

export type EstadoEntrega = 'esperando_flit' | 'recoger_en_flit' | 'para_entregar';
export interface EntregaRuta { id: string; compania: string; estado: EstadoEntrega; placas: string[]; direccion: string | null }
export const ENTREGAS_RUTA: EntregaRuta[] = [
  { id: 'e1', compania: 'leasing', estado: 'esperando_flit', placas: ['ZZB215', 'ZZB221', 'ZZB228', 'ZZB233'], direccion: null },
  { id: 'e2', compania: 'leasing', estado: 'recoger_en_flit', placas: ['ZZA107', 'ZZA112', 'ZZC318'], direccion: 'Calle 10 # 43-20, oficina 501, Loma Verde' },
  { id: 'e3', compania: 'renting', estado: 'para_entregar', placas: ['ZZB204', 'ZZB207'], direccion: null },
];
