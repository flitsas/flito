// Datos 100 % SINTÉTICOS de la maqueta «Recogida del día» (Épica #15021, bloque 1 · v2.1 del 2026-12-12). Descartable: no es producto.
// Nada sale del prototipo ni de una base de datos: placas con prefijo «ZZ»; organismos, compañías, proveedores y personas inventados.
//
// Modelo (decisiones de David, 2026-12-12; todo decidido): varias recogidas en el día. Cada envío de Operaciones
// («Mandar a recoger») es una recogida numerada («Recogida 1 · 9:10 a. m.») con un mensajero para toda la recogida.
// El mensajero se asigna POR OT (organismo × proveedor): una OT nunca tiene dos mensajeros. Una OT del mismo proveedor
// puede ir con otro mensajero como excepción; la de una compañía de otro proveedor pide un mensajero de ese proveedor o
// se desmarcan sus registros. Lo enviado sale de «Pendientes» y queda en su tarjeta; lo que no se envía (o se aprueba
// después) sigue pendiente para la siguiente recogida, con sus días contados. Lo de una compañía con la logística
// encendida y SIN proveedor queda «Bloqueado · sin proveedor»: cuenta con alerta y no se puede mandar a recoger.
// Mientras el mensajero no haya empezado, una OT enviada se puede liberar («Liberar OT», con motivo): sus documentos
// vuelven a pendientes. Una recogida de un día anterior con alguna OT sin cerrar sale arriba, con alerta.
//
// Parámetros (detalle en docs/ux/logistica-recogida-dia-15021-slim.md §17):
//   rol=operaciones|lider · vista=… · agrupar=compania|ot|ninguno · placas=1 · tema=oscuro · consola=etapas ·
//   clientes=0 (sin acceso a «Clientes y proveedores»: el aviso de bloqueados va sin botón; se ve en `sin-proveedor`)
//   vistas: lleno · seleccion · seleccion-mixta · filtros · alerta · sin-alertas · sin-resultados · excepciones ·
//           sin-proveedor · cliente · cliente-lote · enviar · enviar-excepcion · conflicto · conflicto-resuelto ·
//           enviar-todo · sin-mensajeros · error-envio · enviada · siguiente · ver-recogida · cambiar-mensajero ·
//           todo-enviado · otro-envio · ot-abierta · liberar-ot · liberar-ot-error · desactualizada · solo-lectura ·
//           cargando · error · vacio
import { formatoPlaca } from '@/components/flit/Placa';

export type TipoDoc = 'licencia' | 'placa';
/** `ruta`: pendiente (sin `recogida`) o enviado (con `recogida`). `correo`: llega a FLIT por correo. `cliente`: sale de FLITO. */
export type Ubicacion = 'ruta' | 'correo' | 'cliente';
export type Agrupar = 'compania' | 'ot' | 'ninguno';

export interface Doc {
  id: string;
  organismo: string;
  placa: string;
  tipo: TipoDoc;
  /** Id de la compañía. Su proveedor de logística, junto con el organismo, define la OT. */
  compania: string;
  tramite: string;
  /** Tipo de trámite: decide qué documentos se recogen (dec. 4). No se elige en esta pantalla. */
  tipoTramite: string;
  /** Creación del trámite, 'yyyy-mm-dd' (filtro por rango). */
  creado: string;
  /** Días hábiles pendiente, de lunes a viernes sin festivos (1 = primer día). Desde `UMBRAL`, con alerta. */
  dias: number;
  ubicacion: Ubicacion;
  /** Solo en correo: organismo fuera de ruta o marcado a mano por Operaciones. */
  origenCorreo?: 'fuera-de-ruta' | 'marcado';
  /** Solo si lo gestiona el cliente: el motivo que escribió Operaciones. */
  motivo?: string;
  /** Quién y a qué hora lo marcó (correo marcado a mano o gestión del cliente). `fecha` solo si no fue hoy («11 dic.»). */
  marca?: { por: string; hora: string; fecha?: string };
  /** Número de la recogida en que salió. Sin él (y en la ruta), el documento está pendiente. */
  recogida?: number;
  /** Mensajero con el que salió: el de su OT (el de toda la recogida, una excepción o uno del proveedor de la OT). */
  mensajero?: string;
}

/**
 * Un envío de Operaciones. Se numera en el día y el número no se reutiliza. `principal`: el «Mensajero para toda la recogida».
 * Las de días anteriores (con alguna OT sin cerrar) llevan `dia` y una `clave` propia, porque su número es el de su día.
 */
export interface Recogida { numero: number; hora: string; por: string; principal: string; dia?: string; clave?: number }
/** Clave de la recogida en la maqueta: la que llevan sus documentos en `recogida`. */
export const claveRecogida = (r: Recogida) => r.clave ?? r.numero;
/** «9:10 a. m.» o, si es de otro día, «viernes 11 de diciembre, 4:10 p. m.». */
export const cuandoRecogida = (r: Recogida) => (r.dia ? `${r.dia}, ${r.hora}` : r.hora);
/** «1» o «2 del viernes 11 de diciembre»: para textos como «la recogida …». */
export const etiquetaRecogida = (r: Recogida) => (r.dia ? `${r.numero} del ${r.dia}` : `${r.numero}`);

export interface Organismo { id: string; nombre: string; enRuta: boolean }
export interface Proveedor { id: string; nombre: string }
export interface Compania { id: string; nombre: string; proveedor: string }
export interface Mensajero { id: string; nombre: string; proveedor: string }
/** OT = organismo × proveedor de logística (el proveedor es el de la compañía del trámite, ADR-0039). */
export interface Ot { id: string; organismo: string; proveedor: string }

// Parámetros y sellos (en la app vienen del API).
export const UMBRAL = 3;
export const FECHA = 'lunes 14 de diciembre';
export const OPERADOR = 'Operador Demo';
export const OPERADOR_DOS = 'Operador Dos';
export const LT_PENDIENTES = 2;
/** Hora de cada recogida de la maqueta según su número (la app usa la hora del servidor al enviar). */
const HORAS = ['9:10 a. m.', '11:40 a. m.', '2:30 p. m.', '3:15 p. m.', '3:50 p. m.', '4:20 p. m.', '4:45 p. m.', '5:10 p. m.'];
export const horaRecogida = (numero: number) => HORAS[numero - 1] ?? '5:30 p. m.';

const q = new URLSearchParams(location.search);
export const ROL: 'operaciones' | 'lider' = q.get('rol') === 'lider' ? 'lider' : 'operaciones';
export const VISTA = q.get('vista') ?? 'lleno';
export const CONSOLA: 'actual' | 'etapas' = q.get('consola') === 'etapas' ? 'etapas' : 'actual';
const agruparParam = q.get('agrupar');
export const AGRUPAR: Agrupar = agruparParam === 'ot' || agruparParam === 'ninguno' ? agruparParam : 'compania';
/**
 * Dec. 4: la lista de tipos de trámite con placa física arranca VACÍA, así que todo es «Licencia de tránsito».
 * `placas=1` simula que Operaciones agregó «Matrícula inicial» a esa lista: esos trámites traen además la placa.
 */
export const TRAMITES_CON_PLACA: string[] = q.get('placas') === '1' ? ['Matrícula inicial'] : [];
/** `clientes=0`: la persona no tiene la página «Clientes y proveedores» (en la app, `hasPage('clients')` es falso). */
export const PUEDE_CLIENTES = q.get('clientes') !== '0';

export const ORGANISMOS: Organismo[] = [
  { id: 'loma-verde', nombre: 'Tránsito de Loma Verde', enRuta: true },
  { id: 'puerto-arena', nombre: 'Tránsito de Puerto Arena', enRuta: true },
  { id: 'santa-brisa', nombre: 'Tránsito de Santa Brisa', enRuta: true },
  { id: 'valle-claro', nombre: 'Tránsito de Valle Claro', enRuta: true },
  { id: 'cerro-lejano', nombre: 'Tránsito de Cerro Lejano', enRuta: false },
];

export const PROVEEDORES: Proveedor[] = [
  { id: 'andina', nombre: 'Logística Andina' },
  { id: 'valle', nombre: 'Mensajería del Valle' },
  { id: 'norte', nombre: 'Envíos del Norte' },
];

/**
 * Compañía con la logística encendida y SIN proveedor de logística (solo en la vista `sin-proveedor`, para no cambiar
 * las demás): sus documentos quedan «Bloqueado · sin proveedor» hasta que le asignen uno en Parametrización.
 */
const SIN_PROVEEDOR: Compania = { id: 'distribuidora', nombre: 'Distribuidora Ficticia S.A.S.', proveedor: '' };

/** En orden alfabético: es el orden de los grupos «por compañía». */
export const COMPANIAS: Compania[] = [
  { id: 'concesionario', nombre: 'Concesionario Muestra S.A.', proveedor: 'valle' },
  ...(VISTA === 'sin-proveedor' ? [SIN_PROVEEDOR] : []),
  { id: 'flota', nombre: 'Flota Demo S.A.S.', proveedor: 'valle' },
  { id: 'leasing', nombre: 'Leasing Prueba S.A.', proveedor: 'andina' },
  { id: 'renting', nombre: 'Renting Ejemplo S.A.S.', proveedor: 'andina' },
  { id: 'transportes', nombre: 'Transportes Ejemplo S.A.S.', proveedor: 'norte' },
];

export const MENSAJEROS: Mensajero[] = [
  { id: 'ana', nombre: 'Ana Prueba', proveedor: 'andina' },
  { id: 'bruno', nombre: 'Bruno Ejemplo', proveedor: 'andina' },
  { id: 'carla', nombre: 'Carla Muestra', proveedor: 'valle' },
  { id: 'diego', nombre: 'Diego Demo', proveedor: 'valle' },
  { id: 'elena', nombre: 'Elena Ficticia', proveedor: 'norte' },
  { id: 'fabio', nombre: 'Fabio Prueba', proveedor: 'norte' },
];

export const otId = (organismo: string, proveedor: string) => `${organismo}~${proveedor}`;
export const proveedorDe = (compania: string) => COMPANIAS.find((c) => c.id === compania)?.proveedor ?? '';
export const otDe = (d: Pick<Doc, 'organismo' | 'compania'>) => otId(d.organismo, proveedorDe(d.compania));
/** Su compañía tiene la logística encendida y no tiene proveedor: no hay OT posible y no se puede mandar a recoger. */
export const esBloqueado = (d: Pick<Doc, 'compania'>) => !proveedorDe(d.compania);

/** Todas las OT posibles de la ruta, en orden de organismo y proveedor. Se pintan solo las que tienen documentos. */
export const OTS: Ot[] = ORGANISMOS.filter((o) => o.enRuta)
  .flatMap((o) => PROVEEDORES.map((p) => ({ id: otId(o.id, p.id), organismo: o.id, proveedor: p.id })));

/** El último «Mensajero para toda la recogida» que usó Operaciones (el de ayer, al empezar el día): viene preseleccionado. */
export const ULTIMO_AYER = 'ana';

// [organismo, compañía, placa, trámite, tipo de trámite, creado, días hábiles pendiente]
type FilaBase = [string, string, string, string, string, string, number];
const BASE: FilaBase[] = [
  ['loma-verde', 'leasing', 'ZZC302', '48201', 'Traspaso', '2026-12-03', 2],
  ['loma-verde', 'leasing', 'ZZC305', '48229', 'Traspaso', '2026-12-07', 2],
  ['loma-verde', 'renting', 'ZZC311', '48234', 'Matrícula inicial', '2026-12-09', 1],
  ['loma-verde', 'renting', 'ZZC314', '48236', 'Cambio de color', '2026-12-09', 1],
  ['loma-verde', 'flota', 'ZZC318', '48238', 'Traspaso', '2026-12-09', 1],
  ['loma-verde', 'flota', 'ZZC320', '48243', 'Duplicado de licencia', '2026-12-10', 1],
  ['loma-verde', 'concesionario', 'ZZC327', '48249', 'Matrícula inicial', '2026-12-10', 1],
  ['loma-verde', 'concesionario', 'ZZC331', '48251', 'Matrícula inicial', '2026-12-10', 1],
  ['loma-verde', 'concesionario', 'ZZC336', '48254', 'Matrícula inicial', '2026-12-11', 1],
  ['loma-verde', 'transportes', 'ZZF601', '48232', 'Traspaso', '2026-12-07', 2],
  ['puerto-arena', 'renting', 'ZZB204', '48190', 'Traspaso', '2026-11-27', 3],
  ['puerto-arena', 'renting', 'ZZB207', '48195', 'Levantamiento de prenda', '2026-11-30', 3],
  ['puerto-arena', 'renting', 'ZZB210', '48226', 'Traspaso', '2026-12-04', 2],
  ['puerto-arena', 'leasing', 'ZZB215', '48233', 'Traspaso', '2026-12-08', 1],
  ['puerto-arena', 'leasing', 'ZZB221', '48241', 'Inscripción de prenda', '2026-12-09', 1],
  ['puerto-arena', 'leasing', 'ZZB228', '48246', 'Traspaso', '2026-12-10', 1],
  ['puerto-arena', 'leasing', 'ZZB233', '48255', 'Matrícula inicial', '2026-12-11', 1],
  ['santa-brisa', 'flota', 'ZZD402', '48222', 'Traspaso', '2026-12-04', 2],
  ['santa-brisa', 'flota', 'ZZD407', '48237', 'Traspaso', '2026-12-08', 1],
  ['santa-brisa', 'flota', 'ZZD411', '48239', 'Cambio de color', '2026-12-09', 1],
  ['santa-brisa', 'concesionario', 'ZZD415', '48245', 'Matrícula inicial', '2026-12-10', 1],
  ['santa-brisa', 'concesionario', 'ZZD419', '48248', 'Matrícula inicial', '2026-12-10', 1],
  ['santa-brisa', 'concesionario', 'ZZD424', '48253', 'Matrícula inicial', '2026-12-11', 1],
  ['santa-brisa', 'transportes', 'ZZF604', '48256', 'Matrícula inicial', '2026-12-11', 1],
  ['valle-claro', 'renting', 'ZZA101', '48213', 'Traspaso', '2026-11-25', 4],
  ['valle-claro', 'renting', 'ZZA104', '48220', 'Levantamiento de prenda', '2026-12-02', 2],
  ['valle-claro', 'leasing', 'ZZA123', '48250', 'Traspaso', '2026-12-10', 1],
  ['valle-claro', 'leasing', 'ZZA126', '48252', 'Duplicado de licencia', '2026-12-11', 1],
  ['valle-claro', 'flota', 'ZZA107', '48231', 'Traspaso', '2026-12-08', 2],
  ['valle-claro', 'flota', 'ZZA112', '48235', 'Traspaso', '2026-12-09', 1],
  ['valle-claro', 'concesionario', 'ZZA115', '48240', 'Matrícula inicial', '2026-12-09', 1],
  ['valle-claro', 'concesionario', 'ZZA119', '48244', 'Matrícula inicial', '2026-12-10', 1],
  ['valle-claro', 'concesionario', 'ZZA121', '48247', 'Matrícula inicial', '2026-12-10', 1],
  // Organismo fuera de ruta: llegan por correo a FLIT.
  ['cerro-lejano', 'flota', 'ZZE501', '48230', 'Traspaso', '2026-12-07', 2],
  ['cerro-lejano', 'renting', 'ZZE506', '48242', 'Matrícula inicial', '2026-12-09', 1],
];

/**
 * Aprobados DESPUÉS de las recogidas 1 y 2 (12:05 y 12:20 p. m.). No se suman a ninguna recogida que ya salió ni llevan
 * marca de «nuevo» (decisión de David): son pendientes como cualquier otro y salen con la siguiente recogida que envíe.
 */
const APROBADOS_DESPUES: FilaBase[] = [
  ['puerto-arena', 'renting', 'ZZB240', '48261', 'Traspaso', '2026-12-12', 1],
  ['santa-brisa', 'concesionario', 'ZZD430', '48263', 'Matrícula inicial', '2026-12-12', 1],
];
/** Vista `sin-proveedor`: dos documentos de la compañía sin proveedor de logística (bloqueados). */
const FILAS_SIN_PROVEEDOR: FilaBase[] = [
  ['loma-verde', 'distribuidora', 'ZZH801', '48227', 'Traspaso', '2026-12-04', 2],
  ['puerto-arena', 'distribuidora', 'ZZH805', '48257', 'Matrícula inicial', '2026-12-11', 1],
];

/**
 * Recogidas de demostración del día (vistas con algo ya enviado):
 *   1 · 9:10 a. m. — todo lo de la ruta salvo Leasing, con Ana Prueba (Logística Andina) para toda la recogida; lo de
 *       las compañías de Mensajería del Valle fue con Carla Muestra y lo de Envíos del Norte con Elena Ficticia.
 *   2 · 11:40 a. m. — lo de Leasing (Logística Andina) con Bruno Ejemplo.
 * Después se aprobaron dos documentos: quedan pendientes para la siguiente recogida.
 */
export const RECOGIDAS_DEMO: Recogida[] = [
  { numero: 1, hora: horaRecogida(1), por: OPERADOR, principal: 'ana' },
  { numero: 2, hora: horaRecogida(2), por: OPERADOR, principal: 'bruno' },
];
/**
 * Vistas `ot-abierta`, `liberar-ot` y `liberar-ot-error`: la recogida 2 del viernes (día hábil anterior) sigue con sus dos
 * OT sin cerrar, con Carla Muestra (Mensajería del Valle). Desde el día hábil siguiente, alerta.
 */
export const RECOGIDA_ANTERIOR: Recogida = {
  numero: 2, clave: 102, dia: 'viernes 11 de diciembre', hora: '4:10 p. m.', por: OPERADOR, principal: 'carla',
};
const FILAS_ANTERIOR: FilaBase[] = [
  ['loma-verde', 'flota', 'ZZJ903', '48188', 'Traspaso', '2026-11-27', 4],
  ['loma-verde', 'concesionario', 'ZZJ907', '48196', 'Traspaso', '2026-12-01', 3],
  ['santa-brisa', 'flota', 'ZZJ912', '48204', 'Traspaso', '2026-12-02', 3],
];
const CON_ANTERIOR = ['ot-abierta', 'liberar-ot', 'liberar-ot-error'].includes(VISTA);
const DE_PROVEEDOR_R1: Record<string, string> = { andina: 'ana', valle: 'carla', norte: 'elena' };
function recogidaDemo(compania: string): { recogida: number; mensajero: string } {
  if (compania === 'leasing') return { recogida: 2, mensajero: 'bruno' };
  return { recogida: 1, mensajero: DE_PROVEEDOR_R1[proveedorDe(compania)] };
}

export function docsIniciales({ enviada = false }: { enviada?: boolean } = {}): Doc[] {
  const filas = [...BASE, ...(VISTA === 'sin-proveedor' ? FILAS_SIN_PROVEEDOR : []), ...(enviada ? APROBADOS_DESPUES : [])];
  const despues = new Set(APROBADOS_DESPUES.map((f) => f[2]));
  const anterior = new Set(FILAS_ANTERIOR.map((f) => f[2]));
  return [...filas, ...(CON_ANTERIOR ? FILAS_ANTERIOR : [])].flatMap(([organismo, compania, placa, tramite, tipoTramite, creado, dias]): Doc[] => {
    const enRuta = ORGANISMOS.find((o) => o.id === organismo)?.enRuta ?? true;
    const tipos: TipoDoc[] = TRAMITES_CON_PLACA.includes(tipoTramite) ? ['licencia', 'placa'] : ['licencia'];
    const salio = enviada && enRuta && !despues.has(placa);
    return tipos.map((tipo): Doc => ({
      id: `${placa}-${tipo}`, organismo, placa, tipo, compania, tramite, tipoTramite, creado, dias,
      ubicacion: enRuta ? 'ruta' : 'correo',
      ...(enRuta ? {} : { origenCorreo: 'fuera-de-ruta' as const }),
      ...(anterior.has(placa) ? { recogida: claveRecogida(RECOGIDA_ANTERIOR), mensajero: RECOGIDA_ANTERIOR.principal }
        : salio ? recogidaDemo(compania) : {}),
    }));
  });
}

export const nombreOrganismo = (id: string) => ORGANISMOS.find((o) => o.id === id)?.nombre ?? id;
/** Sin proveedor (compañía bloqueada): «Sin proveedor». */
export const nombreProveedor = (id: string) => (id ? PROVEEDORES.find((p) => p.id === id)?.nombre ?? id : 'Sin proveedor');
export const nombreCompania = (id: string) => COMPANIAS.find((c) => c.id === id)?.nombre ?? id;
export const nombreMensajero = (id: string | undefined) => MENSAJEROS.find((m) => m.id === id)?.nombre ?? '';
export const mensajeroPorId = (id: string | undefined) => MENSAJEROS.find((m) => m.id === id);
/** «Ana Prueba · Logística Andina»: así se muestra cada mensajero (decisión 5 de David). */
export const mensajeroConProveedor = (m: Mensajero) => `${m.nombre} · ${nombreProveedor(m.proveedor)}`;
/** «Ana Prueba (Logística Andina)»: dentro de una frase. */
export const mensajeroEnFrase = (id: string | undefined) => {
  const m = mensajeroPorId(id);
  return m ? `${m.nombre} (${nombreProveedor(m.proveedor)})` : '';
};
export const otPartes = (id: string) => { const [organismo, proveedor] = id.split('~'); return { organismo, proveedor }; };
/** «Tránsito de Loma Verde · Logística Andina». */
export const nombreOt = (id: string) => { const p = otPartes(id); return `${nombreOrganismo(p.organismo)} · ${nombreProveedor(p.proveedor)}`; };
export const nombreDoc = (t: TipoDoc) => (t === 'licencia' ? 'Licencia de tránsito' : 'Placa');
/** «Licencia de ZZC 302» / «Placa de ZZC 311»: sujeto de los toasts. */
export const sujetoDoc = (d: Doc) => `${d.tipo === 'licencia' ? 'Licencia' : 'Placa'} de ${formatoPlaca(d.placa)}`;
/** «la licencia de ZZC 302»: para nombres accesibles. */
export const objetoDoc = (d: Doc) => `la ${d.tipo === 'licencia' ? 'licencia' : 'placa'} de ${formatoPlaca(d.placa)}`;
/** Nombre accesible del ⋮ de una fila (único en la página: el foco se mueve por él). */
export const accionesDe = (d: Doc) => `Acciones de ${objetoDoc(d)}`;
export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
/** «A, B y C». */
export const lista = (nombres: string[]) => (nombres.length < 2 ? nombres.join('') : `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`);

const MESES = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sept.', 'oct.', 'nov.', 'dic.'];
/** '2026-12-03' → «3 dic.» (texto, nunca Date: evita el corrimiento de zona horaria). */
export const fechaCorta = (iso: string) => { const [, m, d] = iso.split('-').map(Number); return `${d} ${MESES[m - 1]}`; };

/** Orden de las filas: lo bloqueado primero, luego más días, luego placa, y la licencia antes que la placa. */
export const ordenDocs = (a: Doc, b: Doc) =>
  Number(esBloqueado(b)) - Number(esBloqueado(a))
  || b.dias - a.dias || a.placa.localeCompare(b.placa) || (a.tipo === b.tipo ? 0 : a.tipo === 'licencia' ? -1 : 1);
