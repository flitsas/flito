// Datos 100 % SINTÉTICOS de la maqueta «Direcciones de entrega» (Épica #15021, pieza B4). DESCARTABLE.
// Reglas de apps/web/e2e/helpers/datos-demo.ts: personas solo de NOMBRES_DEMO, teléfonos 3000000xxx, placas de la serie
// ZZ. Compañías, proveedores, organismos, municipios y direcciones inventados (las compañías son las de la maqueta de
// B3U, para que el selector se vea dentro de sus mismos modales). Nada sale de una base real.
//
// Vistas (?vista=…; &rol=proveedor para la coordinadora del proveedor; &tema=oscuro):
//   Gestión, consola:  direcciones · direcciones-elegir · direcciones-cargando · direcciones-error · direcciones-vacia ·
//                      direcciones-editar · direcciones-alias-409 · direcciones-tope · direcciones-desactivar
//   Gestión, Clientes: ficha-direcciones
//   Selector:          programar · programar-otra · programar-alias-409 · programar-sin-libreta · programar-sin-direccion ·
//                      programar-elegir · programar-cargando · programar-error · salida
//   Mensajero:         ruta-entregas · ruta-paso-entrega
// La tabla completa (qué muestra cada vista y su captura) está en docs/ux/logistica-direcciones-15021.md §12.

const q = new URLSearchParams(location.search);
export const VISTA = q.get('vista') ?? 'direcciones';
export type Rol = 'operaciones' | 'proveedor' | 'mensajero';
export const ROL: Rol = VISTA.startsWith('ruta') ? 'mensajero' : q.get('rol') === 'proveedor' ? 'proveedor' : 'operaciones';
export const ES_PROVEEDOR = ROL === 'proveedor';
/** El proveedor de la coordinadora y del mensajero de la maqueta. */
export const PROVEEDOR_SESION = 'andina';
/** Tope de direcciones activas por compañía (en producto, una constante de shared-types, como `LIMITES_ENVIO_SOPORTES`). */
export const MAX_DIRECCIONES = 50;

export const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-CO')} ${n === 1 ? uno : varios}`;
export const pesos = (n: number) => `$ ${n.toLocaleString('es-CO')}`;
/** Calco de `conPunto` de `components/flito/envios/enviosUi.ts`: no duplica el punto de «S.A.» al cerrar la oración. */
export const conPunto = (t: string) => (/[.!?…]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);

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
  /** `clients.address` / `clients.city` de la ficha: lo que se propone cuando la compañía no tiene direcciones guardadas. */
  direccion: string | null; municipio: string | null;
  tarifaFlitCliente: number | null;
}
export const COMPANIAS: Compania[] = [
  { id: 'leasing', nombre: 'Leasing Prueba S.A.', proveedor: 'andina', direccion: 'Calle 10 # 43-20, oficina 501', municipio: 'Loma Verde', tarifaFlitCliente: 14000 },
  { id: 'renting', nombre: 'Renting Ejemplo S.A.S.', proveedor: 'andina', direccion: 'Carrera 7 # 71-21', municipio: 'Puerto Arena', tarifaFlitCliente: 14000 },
  { id: 'concesionario', nombre: 'Concesionario Muestra S.A.', proveedor: 'valle', direccion: null, municipio: null, tarifaFlitCliente: 12500 },
  { id: 'flota', nombre: 'Flota Demo S.A.S.', proveedor: 'valle', direccion: 'Avenida 3 Norte # 25-40', municipio: 'Valle Claro', tarifaFlitCliente: 13000 },
  { id: 'transportes', nombre: 'Transportes Ejemplo S.A.S.', proveedor: 'norte', direccion: 'Diagonal 45 # 12-08', municipio: 'Santa Brisa', tarifaFlitCliente: 15000 },
];
export const compania = (id: string): Compania => COMPANIAS.find((c) => c.id === id) ?? COMPANIAS[0];

export interface Mensajero { id: string; nombre: string; proveedor: string | null }
/** `proveedor: null` = mensajero de FLITO (puede llevar entregas desde FLIT: R13). */
export const MENSAJEROS: Mensajero[] = [
  { id: 'mensajero', nombre: 'Mensajero Demo', proveedor: 'andina' },
  { id: 'carlos', nombre: 'Carlos Demo Ejemplo', proveedor: null },
];
export const mensajero = (id: string): Mensajero => MENSAJEROS.find((m) => m.id === id) ?? MENSAJEROS[0];

// ─────────── Libreta: `DireccionClienteDto[]` por compañía (solo activas) ───────────

export interface DireccionCliente {
  id: string; companiaId: string; alias: string; direccion: string; municipio: string;
  indicaciones: string | null; contactoNombre: string | null; contactoTelefono: string | null; predeterminada: boolean;
}
const dir = (
  id: string, companiaId: string, alias: string, direccion: string, municipio: string,
  indicaciones: string | null, contactoNombre: string | null, contactoTelefono: string | null, predeterminada = false,
): DireccionCliente => ({ id, companiaId, alias, direccion, municipio, indicaciones, contactoNombre, contactoTelefono, predeterminada });

/** Transportes Ejemplo llegó al tope: 50 patios activos. */
const PATIOS = Array.from({ length: MAX_DIRECCIONES }, (_, i) => {
  const n = String(i + 1).padStart(2, '0');
  return dir(`tr-${n}`, 'transportes', `Patio ${n}`, `Diagonal 45 # 12-${n}, patio ${n}`, 'Santa Brisa',
    i === 0 ? 'Portería de carga, horario de 7 a. m. a 5 p. m.' : null, null, i === 0 ? '3000000104' : null, i === 0);
});

export const LIBRETAS: Record<string, DireccionCliente[]> = {
  leasing: [
    dir('le-1', 'leasing', 'Sede principal', 'Calle 10 # 43-20, oficina 501', 'Loma Verde',
      'Recepción del piso 5, preguntar por Contabilidad', 'Laura Demo', '3000000101', true),
    dir('le-2', 'leasing', 'Bodega Norte', 'Carrera 52 # 18-40, bodega 3', 'Loma Verde',
      'Entrada por la portería de carga', null, '3000000102'),
    dir('le-3', 'leasing', 'Oficina jurídica', 'Transversal 9 # 30-12, piso 2', 'Loma Verde',
      'Solo de lunes a viernes, de 8 a. m. a 4 p. m.', 'Laura Demo', null),
    dir('le-4', 'leasing', 'Sucursal Puerto Arena', 'Avenida del Mar # 8-15, local 2', 'Puerto Arena', null, null, null),
  ],
  // Renting y Concesionario no tienen direcciones guardadas: se propone la de la ficha (si la hay).
  renting: [],
  concesionario: [],
  // Flota tiene dos y ninguna predeterminada (desactivaron la que lo era): no se preselecciona ninguna (D4).
  flota: [
    dir('fl-1', 'flota', 'Oficina centro', 'Calle 15 # 4-22, oficina 302', 'Valle Claro', null, null, null),
    dir('fl-2', 'flota', 'Patio Valle Claro', 'Avenida 3 Norte # 25-40', 'Valle Claro',
      'Timbre de la portería 2', null, '3000000103'),
  ],
  transportes: PATIOS,
};

/** Orden de la lista: la predeterminada primero y después por alias. */
export function ordenar(xs: DireccionCliente[]): DireccionCliente[] {
  return [...xs].sort((a, b) => Number(b.predeterminada) - Number(a.predeterminada) || a.alias.localeCompare(b.alias, 'es'));
}

// ─────────── Documentos «En FLIT» (fondo de los modales; calco de B3U) ───────────

export type TipoDoc = 'licencia' | 'placa';
export const nombreDoc = (t: TipoDoc) => (t === 'licencia' ? 'Licencia de tránsito' : 'Placa');
/** «ZZA123» → «ZZA 123» (mismo formato que `formatoPlaca` del kit). */
export const placaTexto = (p: string) => p.replace(/^([A-Z]{3})(\d)/, '$1 $2');

export interface DocEnFlit {
  id: string; placa: string; tipo: TipoDoc; tramite: string; tipoTramite: string; compania: string;
  llego: string; llegoComo: string; dias: number;
}
const enFlit = (placa: string, tramite: string, tipoTramite: string, cia: string, llego: string, llegoComo: string, dias: number): DocEnFlit =>
  ({ id: `${placa}-licencia`, placa, tipo: 'licencia', tramite, tipoTramite, compania: cia, llego, llegoComo, dias });
export const etiquetaDoc = (d: DocEnFlit) => `${nombreDoc(d.tipo)} ${placaTexto(d.placa)}`;

export const EN_FLIT: DocEnFlit[] = [
  enFlit('ZZA107', '48231', 'Traspaso', 'leasing', '9 dic. · con Mensajero Demo', 'desde Tránsito de Loma Verde', 4),
  enFlit('ZZA112', '48235', 'Traspaso', 'leasing', '9 dic. · con Mensajero Demo', 'desde Tránsito de Loma Verde', 4),
  enFlit('ZZC318', '48238', 'Traspaso', 'leasing', '10 dic. · con Mensajero Demo', 'desde Tránsito de Loma Verde', 3),
  enFlit('ZZB204', '48190', 'Traspaso', 'renting', '9 dic. · por correo', 'Correo Ejemplo S.A.S.', 4),
  enFlit('ZZB207', '48195', 'Levantamiento de prenda', 'renting', '9 dic. · por correo', 'Correo Ejemplo S.A.S.', 4),
  enFlit('ZZD424', '48253', 'Matrícula inicial', 'concesionario', '11 dic. · con un mensajero de Mensajería del Valle', 'desde Tránsito de Santa Brisa', 2),
  enFlit('ZZD430', '48263', 'Matrícula inicial', 'concesionario', 'Hoy · con un mensajero de Mensajería del Valle', 'desde Tránsito de Santa Brisa', 1),
  enFlit('ZZD411', '48239', 'Cambio de color', 'flota', 'Hoy · con un mensajero de Mensajería del Valle', 'desde Tránsito de Santa Brisa', 1),
  enFlit('ZZD415', '48245', 'Traspaso', 'flota', '11 dic. · con un mensajero de Mensajería del Valle', 'desde Tránsito de Santa Brisa', 2),
  enFlit('ZZF604', '48256', 'Matrícula inicial', 'transportes', '11 dic. · con un mensajero de Envíos del Norte', 'desde Tránsito de Loma Verde', 2),
];
/** `flito_logistica_recogida_parametros.dias_alerta_en_flit` (por defecto 3). */
export const UMBRAL_FLIT = 3;

// ─────────── Mensajero: «Entregas» de «Mi ruta» (la copia que quedó en el acta) ───────────

export interface DireccionActa {
  direccion: string; municipio: string; indicaciones: string | null; contactoNombre: string | null; contactoTelefono: string | null;
}
export type EstadoEntrega = 'recoger_en_flit' | 'para_entregar';
export interface EntregaRuta { id: string; compania: string; estado: EstadoEntrega; placas: string[]; direccion: DireccionActa | null }
const SEDE = LIBRETAS.leasing[0];
export const ENTREGAS_RUTA: EntregaRuta[] = [
  {
    id: 'e1', compania: 'leasing', estado: 'para_entregar', placas: ['ZZA107', 'ZZA112', 'ZZC318'],
    direccion: { direccion: SEDE.direccion, municipio: SEDE.municipio, indicaciones: SEDE.indicaciones, contactoNombre: SEDE.contactoNombre, contactoTelefono: SEDE.contactoTelefono },
  },
  {
    id: 'e2', compania: 'renting', estado: 'recoger_en_flit', placas: ['ZZB204', 'ZZB207'],
    direccion: { direccion: 'Carrera 7 # 71-21', municipio: 'Puerto Arena', indicaciones: null, contactoNombre: null, contactoTelefono: null },
  },
  { id: 'e3', compania: 'renting', estado: 'para_entregar', placas: ['ZZB210'], direccion: null },
];
