// Épica #15021 (bloque 1, ADR-0062) — «Hoy» de Logística: lógica PURA de la pestaña (diseño §3.8). Sin React ni efectos:
// filtros, agrupación, acciones aplicables por situación (§3.7), cifras de lo pendiente, recogidas del día y la vista previa
// del envío (las OT que se van a crear, su mensajero y sus conflictos).
//
// Reglas que viven aquí y no en los componentes:
//   · ADR-0039 / regla de las 17:40: un mensajero solo recoge documentos de compañías de su proveedor (OT = organismo ×
//     proveedor vigente de la compañía).
//   · ADR-0062 §13: una OT nunca tiene dos mensajeros → la asignación es por OT (`cuerpoDelEnvio`).
//   · La alerta la calcula el API (`DocumentoHoyDto.alerta`: umbral de días hábiles o bloqueado): aquí no se duplica.
// Hora y fecha en Bogotá (UTC−5 fijo, sin horario de verano): los textos no dependen del huso del navegador.
import type {
  AccionDocumentosRecogida,
  DocumentoHoyDto,
  DocumentoOmitido,
  EnvioCuerpo,
  HoyRecogidaDto,
  LlaveDocumento,
  OtRecogidaDto,
  RecogidaResumenDto,
  TipoDocumentoRecogida,
} from '@operaciones/shared-types';

// ── Texto ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** «a», «a y b», «a, b y c». */
export function lista(partes: readonly string[]): string {
  if (partes.length <= 1) return partes[0] ?? '';
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
}

const cmpEs = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' });

// ── Fecha y hora (Bogotá) ─────────────────────────────────────────────────────────────────────────────────────────────

const DESFASE_BOGOTA_MS = 5 * 60 * 60 * 1000;
const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sept.', 'oct.', 'nov.', 'dic.'];
const SOLO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

const enBogota = (iso: string) => new Date(Date.parse(iso) - DESFASE_BOGOTA_MS);

/** `AAAA-MM-DD` del instante en Bogotá. Una fecha sin hora se devuelve tal cual (no se corre al día anterior). */
export function diaBogota(valor: string): string {
  if (SOLO_FECHA.test(valor)) return valor;
  const d = enBogota(valor);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

/** «9:10 a. m.» · «4:05 p. m.». */
export function horaBogota(iso: string): string {
  const d = enBogota(iso);
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getUTCHours();
  // Espacios duros: «4:05 p. m.» no se parte entre líneas en títulos estrechos.
  return `${((h + 11) % 12) + 1}:${String(d.getUTCMinutes()).padStart(2, '0')}\u00a0${h < 12 ? 'a.\u00a0m.' : 'p.\u00a0m.'}`;
}

const fechaUtc = (dia: string) => new Date(`${dia}T12:00:00Z`);

/** «lunes 14 de diciembre» (sin año). */
export function fechaLarga(dia: string): string {
  const d = fechaUtc(dia);
  if (Number.isNaN(d.getTime())) return '';
  return `${DIAS_SEMANA[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
}

/** «8 dic.». */
export function fechaCorta(dia: string): string {
  const d = fechaUtc(diaBogota(dia));
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getUTCDate()} ${MESES_CORTOS[d.getUTCMonth()]}`;
}

/** Cuándo se marcó algo: «8:20 a. m.» si fue hoy; «11 dic., 4:05 p. m.» si fue otro día (v2.1 f). */
export function cuandoMarca(iso: string, hoy: string): string {
  const dia = diaBogota(iso);
  return dia === hoy ? horaBogota(iso) : `${fechaCorta(dia)}, ${horaBogota(iso)}`;
}

/** «a las 2:30 p. m.» · «a la 1:05 p. m.». */
export const aLasHora = (iso: string) => {
  const h = horaBogota(iso);
  return h.startsWith('1:') ? `a la ${h}` : `a las ${h}`;
};

// ── Documentos ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Llave estable de un documento esperado (vale antes y después de materializarlo). */
export const llaveDe = (d: LlaveDocumento) => `${d.tramiteId}:${d.tipoDocumento}`;
export const llaveDocumento = (d: LlaveDocumento): LlaveDocumento => ({ tramiteId: d.tramiteId, tipoDocumento: d.tipoDocumento });

// Los nombres de los documentos vienen del catálogo en cada DTO (`nombreDocumento`, Épica #15055 B1a): ver
// `lib/documentosRecogida.ts`.

/** Par organismo × proveedor: la OT a la que iría el documento. Sin organismo o sin proveedor no hay par. */
export function parDe(d: Pick<DocumentoHoyDto, 'organismoCodigo' | 'proveedorLogisticaId'>): string | null {
  return d.organismoCodigo && d.proveedorLogisticaId ? `${d.organismoCodigo}|${d.proveedorLogisticaId}` : null;
}

/** «Tránsito de Loma Verde · Logística Andina»: así se dice «OT» en pantalla. */
export const nombreOt = (organismo: string, proveedor: string) => `${organismo} · ${proveedor}`;

export type BloqueHoy = 'pendiente' | 'correo' | 'cliente' | 'enviado';

/** Dónde se pinta un documento: «Pendientes» (también lo bloqueado), correo, cliente o la tarjeta de su recogida. */
export function bloqueDe(d: DocumentoHoyDto): BloqueHoy {
  switch (d.situacion) {
    case 'por_enviar':
    case 'bloqueado':
      return 'pendiente';
    case 'por_correo':
      return 'correo';
    case 'in_house':
      return 'cliente';
    default:
      return 'enviado';
  }
}

export const esBloqueado = (d: DocumentoHoyDto) => d.situacion === 'bloqueado';

/** Llega por correo porque Operaciones lo marcó (exclusión viva). Sin exclusión, su organismo está fuera de ruta. */
export const correoMarcado = (d: DocumentoHoyDto) => d.situacion === 'por_correo' && d.exclusion?.tipo === 'por_correo';

export type AccionHoy = 'enviar' | AccionDocumentosRecogida;

/**
 * Acciones que aplican a un documento según su situación (diseño §3.7). Lo que no aplica, el API lo devolvería como
 * omitido; la UI no lo ofrece y lo cuenta en «(k de n)».
 *  · Bloqueado sin proveedor: cliente y correo, pero no se manda a recoger. Sin organismo: nada (`sin_datos`).
 *  · Correo marcado: solo volver a pendientes (para pasarlo al cliente, primero vuelve). Fuera de ruta: solo al cliente.
 */
export function accionesAplicables(d: DocumentoHoyDto): readonly AccionHoy[] {
  switch (d.situacion) {
    case 'por_enviar':
      return parDe(d) ? ['enviar', 'in_house', 'por_correo'] : ['in_house', 'por_correo'];
    case 'bloqueado':
      return d.bloqueo === 'sin_proveedor' ? ['in_house', 'por_correo'] : [];
    case 'por_correo':
      return correoMarcado(d) ? ['volver_a_pendientes'] : ['in_house'];
    case 'in_house':
      return ['volver_a_pendientes'];
    default:
      return [];
  }
}

export const aplica = (d: DocumentoHoyDto, accion: AccionHoy) => accionesAplicables(d).includes(accion);

/** Lo bloqueado primero, luego más días, luego la placa, y por el orden del catálogo (`ordenDocumento`; spec §4.3). */
export function ordenDocs(a: DocumentoHoyDto, b: DocumentoHoyDto): number {
  return Number(esBloqueado(b)) - Number(esBloqueado(a))
    || b.dias - a.dias
    || (a.placa ?? '').localeCompare(b.placa ?? '')
    || a.ordenDocumento - b.ordenDocumento;
}

// ── Filtros (en el cliente: §3.8; nada va en la URL, regla 14) ──────────────────────────────────────────────────────────

export type Agrupar = 'compania' | 'ot' | 'ninguno';

export interface FiltrosHoy {
  companias: number[];
  /** Claves `organismo|proveedor` (ver `parDe`). */
  pares: string[];
  creado: { desde: string; hasta: string };
  documento: '' | TipoDocumentoRecogida;
  alerta: boolean;
  /** «Los gestiona el cliente»: trae también lo marcado hace más de 30 días (`POST …/hoy/buscar`, N18). */
  situacion: '' | 'in_house';
}

export const FILTROS_HOY_VACIOS: FiltrosHoy = {
  companias: [], pares: [], creado: { desde: '', hasta: '' }, documento: '', alerta: false, situacion: '',
};

export function cuantosFiltros(f: FiltrosHoy): number {
  return [
    f.companias.length > 0, f.pares.length > 0, !!(f.creado.desde || f.creado.hasta), !!f.documento, f.alerta, !!f.situacion,
  ].filter(Boolean).length;
}

function pasaBase(d: DocumentoHoyDto, f: FiltrosHoy): boolean {
  if (f.companias.length && !f.companias.includes(d.companiaId)) return false;
  if (f.pares.length) {
    const par = parDe(d);
    if (!par || !f.pares.includes(par)) return false;
  }
  const creado = diaBogota(d.tramiteCreadoEn);
  if (f.creado.desde && creado < f.creado.desde) return false;
  if (f.creado.hasta && creado > f.creado.hasta) return false;
  return !f.documento || d.tipoDocumento === f.documento;
}

export interface ListasHoy {
  pendientes: DocumentoHoyDto[];
  correo: DocumentoHoyDto[];
  cliente: DocumentoHoyDto[];
}

/**
 * Lo que se ve de cada bloque con los filtros. «Alerta» deja solo lo pendiente con alerta (lo bloqueado incluido) y
 * oculta correo y cliente (D6). «Los gestiona el cliente» deja solo ese bloque.
 */
/** «Con alerta» = llega al umbral de días hábiles o está bloqueado (spec §4.3: el filtro y la cifra incluyen lo bloqueado). */
export const conAlerta = (d: DocumentoHoyDto) => d.alerta || esBloqueado(d);

export function filtrarHoy(docs: readonly DocumentoHoyDto[], f: FiltrosHoy): ListasHoy {
  const de = (bloque: BloqueHoy, extra: (d: DocumentoHoyDto) => boolean = () => true) =>
    docs.filter((d) => bloqueDe(d) === bloque && pasaBase(d, f) && extra(d)).sort(ordenDocs);
  return {
    pendientes: f.situacion ? [] : de('pendiente', (d) => !f.alerta || conAlerta(d)),
    correo: f.alerta || f.situacion ? [] : de('correo'),
    cliente: f.alerta ? [] : de('cliente'),
  };
}

/**
 * Cuerpo de `POST …/hoy/buscar` con los filtros de la pantalla. Se usa cuando la lectura vino `truncado` o con la
 * situación «Los gestiona el cliente» (sin la ventana de 30 días). Los filtros viajan en el body, nunca en la URL.
 */
export function cuerpoBuscarHoy(f: FiltrosHoy) {
  return {
    ...(f.companias.length ? { companiaIds: f.companias } : {}),
    ...(f.pares.length
      ? {
        pares: f.pares.map((p) => {
          const [organismoCodigo, proveedorLogisticaId] = p.split('|');
          return { organismoCodigo, proveedorLogisticaId };
        }),
      }
      : {}),
    ...(f.documento ? { tiposDocumento: [f.documento] } : {}),
    ...(f.creado.desde ? { tramiteCreadoDesde: f.creado.desde } : {}),
    ...(f.creado.hasta ? { tramiteCreadoHasta: f.creado.hasta } : {}),
    ...(f.alerta ? { conAlerta: true } : {}),
    ...(f.situacion ? { situaciones: [f.situacion] } : {}),
  };
}

// ── Agrupación ────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface GrupoHoy {
  clave: string;
  titulo: string;
  docs: DocumentoHoyDto[];
  /** Agrupando por compañía: su proveedor de logística (null si no tiene). */
  proveedorNombre: string | null;
}

/**
 * Compañía (orden alfabético) · OT (par organismo × proveedor; lo que no tiene par va al final en «Sin OT») · Ninguno.
 * El contrato no trae el orden de la ruta: las OT van por organismo y proveedor, en orden alfabético.
 */
export function agruparHoy(docs: readonly DocumentoHoyDto[], agrupar: Agrupar): GrupoHoy[] {
  if (agrupar === 'ninguno') return [{ clave: 'todos', titulo: 'Pendientes', docs: [...docs].sort(ordenDocs), proveedorNombre: null }];
  const mapa = new Map<string, GrupoHoy>();
  const sinOt: DocumentoHoyDto[] = [];
  for (const d of docs) {
    const par = parDe(d);
    if (agrupar === 'ot' && !par) {
      sinOt.push(d);
      continue;
    }
    const clave = agrupar === 'compania' ? `compania:${d.companiaId}` : `ot:${par}`;
    const titulo = agrupar === 'compania' ? d.companiaNombre : nombreOt(d.organismoNombre ?? '', d.proveedorNombre ?? '');
    const g = mapa.get(clave) ?? { clave, titulo, docs: [], proveedorNombre: null };
    g.docs.push(d);
    if (agrupar === 'compania' && !g.proveedorNombre && d.proveedorNombre) g.proveedorNombre = d.proveedorNombre;
    mapa.set(clave, g);
  }
  const grupos = [...mapa.values()].sort((a, b) => cmpEs(a.titulo, b.titulo));
  for (const g of grupos) g.docs.sort(ordenDocs);
  if (sinOt.length) grupos.push({ clave: 'ot:sin', titulo: 'Sin OT', docs: sinOt.sort(ordenDocs), proveedorNombre: null });
  return grupos;
}

/**
 * Resumen del encabezado de un grupo: «Mensajería del Valle · 2 de días anteriores · 1 con alerta» · «Todo está en su
 * primer día» · con el filtro Alerta, «2 con alerta» · compañía sin proveedor, «Sin proveedor de logística · 2 bloqueados».
 */
export function resumenGrupo(g: GrupoHoy, opciones: { agrupar: Agrupar; soloAlerta: boolean }): string {
  const ds = g.docs;
  const bloqueados = ds.filter(esBloqueado);
  const sinProveedor = bloqueados.filter((d) => d.bloqueo === 'sin_proveedor').length;
  if (bloqueados.length && bloqueados.length === ds.length) {
    const cuantos = plural(bloqueados.length, 'bloqueado', 'bloqueados');
    if (sinProveedor === bloqueados.length) return `Sin proveedor de logística · ${cuantos}`;
    if (sinProveedor === 0) return `Sin organismo · ${cuantos}`;
    return cuantos;
  }
  let texto: string;
  if (opciones.soloAlerta) {
    texto = `${ds.filter(conAlerta).length} con alerta`;
  } else {
    const previos = ds.filter((d) => d.dias >= 2).length;
    const alerta = ds.filter((d) => d.alerta).length;
    const partes = [
      previos ? `${previos} de días anteriores` : '',
      alerta ? `${alerta} con alerta` : '',
      bloqueados.length ? plural(bloqueados.length, 'bloqueado', 'bloqueados') : '',
    ].filter(Boolean);
    texto = partes.length ? partes.join(' · ') : 'Todo está en su primer día';
  }
  return opciones.agrupar === 'compania' && g.proveedorNombre ? `${g.proveedorNombre} · ${texto}` : texto;
}

// ── Cifras de lo pendiente (sobre TODO lo pendiente, no sobre lo filtrado) ─────────────────────────────────────────────

export interface CifrasPendientes {
  total: number;
  /** OT a las que iría lo pendiente (pares distintos). Lo bloqueado no tiene OT. */
  ots: number;
  sinProveedor: number;
  sinOrganismo: number;
  bloqueados: number;
  deAntes: number;
  /** Con alerta por días hábiles (sin contar lo bloqueado). */
  porDias: number;
  /** Por días hábiles más lo bloqueado. */
  conAlerta: number;
}

export function cifrasPendientes(pendientes: readonly DocumentoHoyDto[]): CifrasPendientes {
  const bloqueados = pendientes.filter(esBloqueado);
  const porDias = pendientes.filter((d) => !esBloqueado(d) && d.alerta).length;
  return {
    total: pendientes.length,
    ots: new Set(pendientes.map(parDe).filter(Boolean)).size,
    sinProveedor: bloqueados.filter((d) => d.bloqueo === 'sin_proveedor').length,
    sinOrganismo: bloqueados.filter((d) => d.bloqueo !== 'sin_proveedor').length,
    bloqueados: bloqueados.length,
    deAntes: pendientes.filter((d) => d.dias >= 2).length,
    porDias,
    conAlerta: porDias + bloqueados.length,
  };
}

/** «en 8 OT» · «en 8 OT y 2 sin proveedor» · «2 sin proveedor» (todo bloqueado). */
function dondeVan(c: CifrasPendientes): string {
  const partes = [
    c.ots ? `en ${plural(c.ots, 'OT', 'OT')}` : '',
    c.sinProveedor ? `${c.sinProveedor} sin proveedor` : '',
    c.sinOrganismo ? `${c.sinOrganismo} sin organismo` : '',
  ].filter(Boolean);
  return lista(partes);
}

/** Pie de «Pendientes»: «en 8 OT · 3 vienen de días anteriores» · en 0, «nada por enviar». */
export function piePendientes(c: CifrasPendientes): string {
  if (!c.total) return 'nada por enviar';
  return `${dondeVan(c)} · ${c.deAntes} ${c.deAntes === 1 ? 'viene' : 'vienen'} de días anteriores`;
}

/** Pie de «Con alerta»: por días, por bloqueo o los dos. */
export function pieAlerta(c: CifrasPendientes, umbral: number): string {
  if (!c.conAlerta) return `nada llega a ${umbral} días hábiles`;
  if (!c.bloqueados) return `${c.porDias === 1 ? 'lleva' : 'llevan'} ${umbral} días hábiles o más esperando`;
  const causa = c.sinOrganismo === 0 ? 'sin proveedor' : c.sinProveedor === 0 ? 'sin organismo' : 'bloqueados';
  if (!c.porDias) {
    const quien = c.bloqueados === 1 ? 'bloqueado' : 'bloqueados';
    if (causa === 'sin proveedor') return `${quien}: sin proveedor de logística`;
    if (causa === 'sin organismo') return `${quien}: el trámite no tiene organismo`;
    return quien;
  }
  return `${c.porDias} por días hábiles · ${c.bloqueados} ${causa}`;
}

/** Línea de estado de la lista (sin selección). */
export function textoLineaLista(c: CifrasPendientes, visibles: number, filtros: number, puedeOperar: boolean): string {
  if (filtros) return `Se ven ${visibles} de ${plural(c.total, 'documento pendiente', 'documentos pendientes')}.`;
  const donde = dondeVan(c);
  return `${plural(c.total, 'documento pendiente', 'documentos pendientes')}${donde ? `, ${donde}` : ''}.${puedeOperar ? ' Marque los que se recogen.' : ''}`;
}

// ── Recogidas del día ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface OtConDocs {
  ot: OtRecogidaDto;
  docs: DocumentoHoyDto[];
}

export interface MensajeroDeRecogida {
  mensajeroId: number;
  nombre: string;
  proveedorNombre: string;
  ots: OtConDocs[];
  total: number;
}

export interface RecogidaVista {
  recogida: RecogidaResumenDto;
  deHoy: boolean;
  /** Sus OT vigentes (sin las liberadas), por organismo. */
  ots: OtRecogidaDto[];
  /** Sus documentos (situación `en_ot`). */
  docs: DocumentoHoyDto[];
  /** De un día anterior: alguna OT sin cerrar ya tiene alerta (la marca el API desde el día hábil siguiente). */
  alerta: boolean;
}

const OT_ABIERTA = new Set(['enviada', 'iniciada']);

export function vistaRecogida(r: RecogidaResumenDto, datos: Pick<HoyRecogidaDto, 'hoy' | 'ots' | 'documentos'>): RecogidaVista {
  const ots = datos.ots
    .filter((o) => o.recogidaId === r.id && o.estado !== 'liberada')
    .sort((a, b) => cmpEs(a.proveedor.nombre, b.proveedor.nombre) || cmpEs(a.organismoNombre, b.organismoNombre));
  return {
    recogida: r,
    deHoy: diaBogota(r.enviadaEn) === datos.hoy,
    ots,
    docs: datos.documentos.filter((d) => d.situacion === 'en_ot' && d.ot?.recogidaId === r.id).sort(ordenDocs),
    alerta: ots.some((o) => o.alerta && OT_ABIERTA.has(o.estado)),
  };
}

/**
 * Las recogidas que pinta «Hoy»: las de días anteriores con alguna OT sin cerrar (la más vieja primero) y las de hoy en
 * orden de envío (también las anuladas, que se ven sin acciones).
 */
export function recogidasDelDia(datos: Pick<HoyRecogidaDto, 'hoy' | 'recogidas' | 'ots' | 'documentos'>) {
  const todas = datos.recogidas.map((r) => vistaRecogida(r, datos));
  return {
    anteriores: todas
      .filter((v) => !v.deHoy && v.recogida.estado === 'enviada')
      .sort((a, b) => Date.parse(a.recogida.enviadaEn) - Date.parse(b.recogida.enviadaEn)),
    deHoy: todas.filter((v) => v.deHoy).sort((a, b) => a.recogida.numero - b.recogida.numero),
  };
}

/** El número de la próxima recogida: el siguiente del día (las anuladas cuentan; las de días anteriores, no). */
export function siguienteNumero(deHoy: readonly RecogidaVista[]): number {
  return deHoy.reduce((max, v) => Math.max(max, v.recogida.numero), 0) + 1;
}

/** Lo que lleva cada mensajero, OT por OT (por proveedor y luego por nombre). */
export function porMensajero(v: RecogidaVista): MensajeroDeRecogida[] {
  const mapa = new Map<number, MensajeroDeRecogida>();
  for (const ot of v.ots) {
    const g = mapa.get(ot.mensajero.id)
      ?? { mensajeroId: ot.mensajero.id, nombre: ot.mensajero.nombre, proveedorNombre: ot.proveedor.nombre, ots: [], total: 0 };
    const docs = v.docs.filter((d) => d.ot?.id === ot.id);
    g.ots.push({ ot, docs });
    g.total += docs.length;
    mapa.set(ot.mensajero.id, g);
  }
  return [...mapa.values()].sort((a, b) => cmpEs(a.proveedorNombre, b.proveedorNombre) || cmpEs(a.nombre, b.nombre));
}

/**
 * Mensajero «de toda la recogida» al cambiarla. El contrato no lo guarda: es el que lleva más documentos (a igualdad, el
 * primero por proveedor y nombre). Las demás OT de su proveedor se ven como excepción.
 */
export function principalDe(v: RecogidaVista): number | null {
  const grupos = porMensajero(v);
  if (!grupos.length) return null;
  return [...grupos].sort((a, b) => b.total - a.total)[0].mensajeroId;
}

/** «1» · «2 del viernes 11 de diciembre» (para los nombres accesibles y los toasts). */
export function etiquetaRecogida(v: RecogidaVista): string {
  return v.deHoy ? `${v.recogida.numero}` : `${v.recogida.numero} del ${fechaLarga(diaBogota(v.recogida.enviadaEn))}`;
}

/** «9:10 a. m.» · «viernes 11 de diciembre, 4:10 p. m.». */
export function cuandoRecogida(v: RecogidaVista): string {
  const hora = horaBogota(v.recogida.enviadaEn);
  return v.deHoy ? hora : `${fechaLarga(diaBogota(v.recogida.enviadaEn))}, ${hora}`;
}

// ── Envío: mensajero por OT, excepciones y conflictos (§3.6, spec §5) ─────────────────────────────────────────────────

export interface MensajeroOpcion {
  id: number;
  nombre: string;
  proveedorId: string;
  proveedorNombre: string;
}

export interface SeleccionEnvio {
  /** «Mensajero para toda la recogida». */
  principal: number | null;
  /** Par → mensajero elegido a mano: excepción (OT del proveedor del de arriba) o el de una OT en conflicto. */
  porOt: Readonly<Record<string, number>>;
  /** Llaves desmarcadas en la modal (desmarcar = no se envía y sigue pendiente). */
  desmarcados: ReadonlySet<string>;
}

export interface OtEnvio {
  par: string;
  organismoCodigo: string;
  organismoNombre: string;
  proveedorId: string;
  proveedorNombre: string;
  /** Todos sus documentos en la modal, marcados o no. */
  docs: DocumentoHoyDto[];
  marcados: DocumentoHoyDto[];
  /** El elegido a mano o, si la OT es del proveedor del de arriba, el de arriba. */
  mensajeroId: number | null;
  /** Tiene un mensajero activo de SU proveedor (ADR-0039). */
  valida: boolean;
  /** Su proveedor no es el del de arriba: pide un mensajero de su proveedor o desmarcar sus registros. */
  enConflicto: boolean;
  /** Del proveedor del de arriba, con otro mensajero. */
  excepcion: boolean;
}

/** Las OT que va a crear el envío (o que tiene la recogida al cambiarla), con su mensajero y si están resueltas. */
export function otsDelEnvio(docs: readonly DocumentoHoyDto[], sel: SeleccionEnvio, mensajeros: readonly MensajeroOpcion[]): OtEnvio[] {
  const porId = new Map(mensajeros.map((m) => [m.id, m]));
  const principal = sel.principal != null ? porId.get(sel.principal) : undefined;
  const mapa = new Map<string, OtEnvio>();
  for (const d of docs) {
    const par = parDe(d);
    if (!par || !d.organismoCodigo || !d.proveedorLogisticaId) continue;
    const ot = mapa.get(par) ?? {
      par,
      organismoCodigo: d.organismoCodigo,
      organismoNombre: d.organismoNombre ?? d.organismoCodigo,
      proveedorId: d.proveedorLogisticaId,
      proveedorNombre: d.proveedorNombre ?? '',
      docs: [],
      marcados: [],
      mensajeroId: null,
      valida: false,
      enConflicto: false,
      excepcion: false,
    };
    ot.docs.push(d);
    if (!sel.desmarcados.has(llaveDe(d))) ot.marcados.push(d);
    mapa.set(par, ot);
  }
  for (const ot of mapa.values()) {
    const aMano = sel.porOt[ot.par];
    const delPrincipal = !!principal && ot.proveedorId === principal.proveedorId;
    ot.mensajeroId = aMano ?? (delPrincipal && principal ? principal.id : null);
    const m = ot.mensajeroId != null ? porId.get(ot.mensajeroId) : undefined;
    ot.valida = !!m && m.proveedorId === ot.proveedorId;
    ot.enConflicto = !!principal && !delPrincipal;
    ot.excepcion = delPrincipal && aMano != null && aMano !== principal?.id;
    ot.docs.sort(ordenDocs);
    ot.marcados.sort(ordenDocs);
  }
  return [...mapa.values()].sort((a, b) => cmpEs(a.proveedorNombre, b.proveedorNombre) || cmpEs(a.organismoNombre, b.organismoNombre));
}

/** `EnvioCuerpo` con UNA asignación por OT con algo marcado (el servidor no completa asignaciones). */
export function cuerpoDelEnvio(ots: readonly OtEnvio[]): EnvioCuerpo {
  const conDocs = ots.filter((o) => o.marcados.length > 0 && o.mensajeroId != null);
  return {
    documentos: conDocs.flatMap((o) => o.marcados.map(llaveDocumento)),
    asignaciones: conDocs.map((o) => ({
      organismoCodigo: o.organismoCodigo,
      proveedorLogisticaId: o.proveedorId,
      mensajeroId: o.mensajeroId as number,
    })),
  };
}

export interface ResumenEnvio {
  /** Se puede mandar (o guardar). */
  listo: boolean;
  /** Por qué no se puede, en tinta 1 en el pie; vacío si se puede. */
  motivo: string;
  /** Qué sale: «Sale Ana Prueba con 3 documentos.» */
  salida: string;
  marcados: number;
  ots: number;
}

/**
 * El pie fijo de la modal (D-UX-4): por qué no se puede mandar o qué va a salir. Listo = hay mensajero arriba, queda algo
 * marcado y cada OT con algo marcado tiene un mensajero activo de su proveedor.
 */
export function resumenEnvio(ots: readonly OtEnvio[], sel: SeleccionEnvio, mensajeros: readonly MensajeroOpcion[], modo: 'enviar' | 'cambiar'): ResumenEnvio {
  const porId = new Map(mensajeros.map((m) => [m.id, m]));
  const conMarcados = ots.filter((o) => o.marcados.length > 0);
  const marcados = conMarcados.reduce((n, o) => n + o.marcados.length, 0);
  const sinResolver = conMarcados.filter((o) => !o.valida);
  const docsSinResolver = sinResolver.reduce((n, o) => n + o.marcados.length, 0);
  const principal = sel.principal != null ? porId.get(sel.principal) : undefined;

  let motivo = '';
  if (!principal) motivo = 'Elija el mensajero para toda la recogida.';
  else if (!marcados) motivo = 'No queda nada marcado: marque al menos un documento.';
  else if (sinResolver.length) {
    const soloDesmarcar = sinResolver.every((o) => !mensajeros.some((m) => m.proveedorId === o.proveedorId));
    if (soloDesmarcar) {
      const lo = docsSinResolver === 1 ? 'lo' : 'los';
      motivo = `Falta resolver ${plural(docsSinResolver, 'documento', 'documentos')}: desmárque${lo} para no incluir${lo} en esta recogida.`;
    } else {
      const cuantas = sinResolver.length === 1 ? 'Falta 1 OT' : `Faltan ${sinResolver.length} OT`;
      motivo = `${cuantas} por resolver: elija un mensajero de su proveedor o desmarque ${docsSinResolver === 1 ? 'su documento' : 'sus documentos'}.`;
    }
  }

  const carga = new Map<number, number>();
  for (const o of conMarcados) if (o.valida && o.mensajeroId != null) carga.set(o.mensajeroId, (carga.get(o.mensajeroId) ?? 0) + o.marcados.length);
  const nombre = (id: number) => porId.get(id)?.nombre ?? '';
  const filas = [...carga.entries()].sort((a, b) => b[1] - a[1] || cmpEs(nombre(a[0]), nombre(b[0])));
  const enviar = modo === 'enviar';
  let salida = '';
  if (filas.length === 1) {
    salida = `${enviar ? 'Sale' : 'Va'} ${nombre(filas[0][0])} con ${plural(filas[0][1], 'documento', 'documentos')}.`;
  } else if (filas.length > 1) {
    const partes = filas.map(([id, n], i) => `${nombre(id)} con ${i === 0 ? plural(n, 'documento', 'documentos') : n}`);
    salida = `${enviar ? 'Salen' : 'Van'} ${filas.length} mensajeros: ${lista(partes)}.`;
  }
  return { listo: !motivo, motivo, salida, marcados, ots: conMarcados.length };
}

/** «Ana Prueba (Logística Andina)». */
export const mensajeroEnFrase = (m: MensajeroOpcion) => `${m.nombre} (${m.proveedorNombre})`;

/** Aviso de una sección en conflicto (spec §9, «Caso b»). */
export function textoConflicto(k: number, proveedor: string, principal: MensajeroOpcion | undefined, sinMensajeros: boolean): string {
  const uno = k === 1;
  const sujeto = uno ? `1 documento es de una compañía que trabaja con ${proveedor}` : `${k} documentos son de compañías que trabajan con ${proveedor}`;
  const lo = uno ? 'lo' : 'los';
  if (sinMensajeros) return `${sujeto}, que no tiene mensajeros activos. Desmárque${lo} para no incluir${lo} en esta recogida.`;
  const quien = principal ? `${mensajeroEnFrase(principal)} no puede recoger${lo}. ` : '';
  return `${sujeto}. ${quien}Elija un mensajero de ${proveedor} o desmárque${lo} para no incluir${lo} en esta recogida.`;
}

/** «Listo: los 4 van con Carla Muestra.» · «Listo: 1 va con Elena Ficticia y 1 desmarcado sigue en pendientes.» */
export function textoResuelto(ots: readonly OtEnvio[], mensajeros: readonly MensajeroOpcion[]): string {
  const marcados = ots.reduce((n, o) => n + o.marcados.length, 0);
  const desmarcados = ots.reduce((n, o) => n + o.docs.length - o.marcados.length, 0);
  if (!marcados) {
    return desmarcados === 1 ? 'Desmarcado: sigue en pendientes y no va en esta recogida.'
      : `Desmarcados: los ${desmarcados} siguen en pendientes y no van en esta recogida.`;
  }
  const nombre = (id: number | null) => mensajeros.find((m) => m.id === id)?.nombre ?? '';
  const carga = new Map<string, number>();
  for (const o of ots) if (o.marcados.length) carga.set(nombre(o.mensajeroId), (carga.get(nombre(o.mensajeroId)) ?? 0) + o.marcados.length);
  const filas = [...carga.entries()];
  const partes = filas.length === 1 && !desmarcados
    ? [marcados === 1 ? `va con ${filas[0][0]}` : `los ${marcados} van con ${filas[0][0]}`]
    : filas.map(([m, n]) => `${n} ${n === 1 ? 'va' : 'van'} con ${m}`);
  if (desmarcados) partes.push(desmarcados === 1 ? '1 desmarcado sigue en pendientes' : `${desmarcados} desmarcados siguen en pendientes`);
  return `Listo: ${lista(partes)}.`;
}

// ── Errores en lenguaje de negocio (las listas del API solo traen ids: los nombres salen de lo que hay en pantalla) ──────

/**
 * 409 `DOCUMENTOS_NO_ENVIABLES`: qué pasó con lo marcado, leído en la lectura nueva. «Operador Dos envió la recogida 3 a
 * las 2:30 p. m. con 2 de los 5 documentos que usted tenía marcados. Los otros 3 siguen pendientes.»
 */
export function textoOtroEnvio(
  marcados: number, afectadas: readonly LlaveDocumento[], fresco: Pick<HoyRecogidaDto, 'documentos' | 'recogidas'>,
  /** ADR-0063: llave → «la placa de ZZA 101» de lo que el operador sumó en el modal (no estaba en pendientes). */
  sumadas: ReadonlyMap<string, string> = new Map(),
): string {
  const porLlave = new Map(fresco.documentos.map((d) => [llaveDe(d), d]));
  const porRecogida = new Map<string, number>();
  let correo = 0;
  let cliente = 0;
  let bloqueados = 0;
  let otros = 0;
  const noSumadas: string[] = [];
  for (const k of afectadas) {
    const d = porLlave.get(llaveDe(k));
    const sumada = sumadas.get(llaveDe(k));
    if (sumada && !d) { noSumadas.push(sumada); continue; }
    if (d?.situacion === 'en_ot' && d.ot) porRecogida.set(d.ot.recogidaId, (porRecogida.get(d.ot.recogidaId) ?? 0) + 1);
    else if (d?.situacion === 'por_correo') correo += 1;
    else if (d?.situacion === 'in_house') cliente += 1;
    else if (d?.situacion === 'bloqueado') bloqueados += 1;
    else otros += 1;
  }
  const frases: string[] = [];
  for (const [id, k] of porRecogida) {
    const r = fresco.recogidas.find((x) => x.id === id);
    const cuantos = k === marcados
      ? (k === 1 ? 'el documento que usted tenía marcado' : `los ${k} documentos que usted tenía marcados`)
      : `${k} de los ${marcados} documentos que usted tenía marcados`;
    frases.push(r
      ? `${r.enviadaPorNombre} envió la recogida ${r.numero} ${aLasHora(r.enviadaEn)} con ${cuantos}.`
      : `Otra persona mandó a recoger ${cuantos}.`);
  }
  if (correo) frases.push(`${correo === 1 ? '1 pasó' : `${correo} pasaron`} a «Llegan por correo a FLIT».`);
  if (cliente) frases.push(`${cliente === 1 ? '1 ahora lo gestiona' : `${cliente} ahora los gestiona`} el cliente.`);
  if (bloqueados) frases.push(`${bloqueados === 1 ? '1 quedó bloqueado' : `${bloqueados} quedaron bloqueados`}: no se puede mandar a recoger.`);
  if (otros) frases.push(`${otros === 1 ? '1 ya no está pendiente' : `${otros} ya no están pendientes`}.`);
  if (noSumadas.length) {
    frases.push(noSumadas.length === 1
      ? `No se pudo sumar un documento porque el trámite ya lo tiene en otro estado: ${noSumadas[0]}.`
      : `No se pudieron sumar ${noSumadas.length} documentos porque sus trámites ya los tienen en otro estado: ${lista(noSumadas)}.`);
  }
  const quedan = marcados - afectadas.length;
  frases.push(quedan > 0 ? (quedan === 1 ? 'El otro sigue pendiente.' : `Los otros ${quedan} siguen pendientes.`) : 'Le mostramos cómo quedó.');
  return frases.join(' ');
}

const MOTIVO_OMISION: Record<DocumentoOmitido['motivo'], string> = {
  no_pendiente: 'ya no está pendiente',
  ya_excluido: 'ya tenía otra excepción',
  sin_exclusion: 'ya estaba en pendientes',
  en_ot: 'ya salió en una recogida',
  sin_datos: 'su trámite no tiene organismo',
  organismo_fuera_de_ruta: 'su organismo está fuera de ruta: sigue llegando por correo a FLIT',
};

/**
 * Omitidos del lote (ADR-0062 L1) en lenguaje de negocio, con lo que se ve en pantalla y la lectura nueva:
 * «la licencia de ZZA 107 ya salió en la OT de Ana Prueba». Hasta tres; el resto, «y N más».
 */
export function textoOmitidos(
  omitidos: readonly DocumentoOmitido[],
  antes: ReadonlyMap<string, DocumentoHoyDto>,
  despues: ReadonlyMap<string, DocumentoHoyDto>,
  nombrar: (d: DocumentoHoyDto) => string,
): string {
  const partes = omitidos.slice(0, 3).map((o) => {
    const k = llaveDe(o);
    const d = despues.get(k) ?? antes.get(k);
    const quien = d ? nombrar(d) : 'un documento';
    let por = MOTIVO_OMISION[o.motivo] ?? 'no aplica';
    if (o.motivo === 'en_ot' && d?.ot?.mensajeroNombre) por = `ya salió en la OT de ${d.ot.mensajeroNombre}`;
    if (o.motivo === 'ya_excluido' && d?.situacion === 'por_correo') por = 'ya llega por correo a FLIT';
    if (o.motivo === 'ya_excluido' && d?.situacion === 'in_house') por = 'ya lo gestiona el cliente';
    return `${quien} ${por}`;
  });
  const resto = omitidos.length - partes.length;
  return `No se aplicó a ${omitidos.length}: ${partes.join('; ')}${resto > 0 ? `; y ${resto} más` : ''}.`;
}
